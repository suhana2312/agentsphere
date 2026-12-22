import crypto from 'crypto';
import { Pool, PoolClient } from 'pg';

const AI_GATEWAY_URL = process.env.AI_GATEWAY_URL || 'http://127.0.0.1:8000';
const SERVICE_AUTH_SECRET =
  process.env.SERVICE_AUTH_SECRET || 'dev_service_auth_secret_change_in_prod';
const WEBHOOK_SIGNING_SECRET =
  process.env.WEBHOOK_SIGNING_SECRET || 'dev_webhook_secret_change_in_prod';

async function withTx<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function reserveTenantQuota(
  pool: Pool,
  tenantId: string,
  estTokens: number,
  estUsd: number
): Promise<{ allowed: boolean; reason?: string }> {
  return withTx(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM usage_quotas WHERE tenant_id = $1 FOR UPDATE',
      [tenantId]
    );
    if (rows.length === 0) return { allowed: false, reason: 'Missing tenant quota' };
    const q = rows[0];
    if (Number(q.used_tokens_today) + Number(q.reserved_tokens) + estTokens > Number(q.daily_token_limit)) {
      return { allowed: false, reason: 'Daily token limit exceeded' };
    }
    if (Number(q.used_spend_today_usd) + Number(q.reserved_spend_usd) + estUsd > Number(q.daily_spend_limit_usd)) {
      return { allowed: false, reason: 'Daily spending limit exceeded' };
    }
    await client.query(
      `UPDATE usage_quotas
       SET reserved_tokens = reserved_tokens + $1, reserved_spend_usd = reserved_spend_usd + $2
       WHERE tenant_id = $3`,
      [estTokens, estUsd, tenantId]
    );
    return { allowed: true };
  });
}

async function reconcileTenantQuota(
  pool: Pool,
  tenantId: string,
  executionId: string,
  agentId: string | null,
  estTokens: number,
  estUsd: number,
  inTok: number,
  outTok: number,
  actualUsd: number,
  model: string,
  providerType: string,
  correlationId: string
) {
  const total = inTok + outTok;
  await withTx(pool, async (client) => {
    await client.query(
      `UPDATE usage_quotas
       SET reserved_tokens = GREATEST(0, reserved_tokens - $1),
           reserved_spend_usd = GREATEST(0, reserved_spend_usd - $2),
           used_tokens_today = used_tokens_today + $3,
           used_tokens_month = used_tokens_month + $3,
           used_spend_today_usd = used_spend_today_usd + $4,
           used_spend_month_usd = used_spend_month_usd + $4,
           updated_at = NOW()
       WHERE tenant_id = $5`,
      [estTokens, estUsd, total, actualUsd, tenantId]
    );
    await client.query(
      `INSERT INTO usage_records
       (tenant_id, execution_id, agent_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, $10)`,
      [tenantId, executionId, agentId, model, providerType, inTok, outTok, total, actualUsd, correlationId]
    );
  });
}

export async function runExecution(
  pool: Pool,
  executionId: string,
  tenantId: string,
  resumeFromApprovalId?: string
): Promise<void> {
  const eRes = await pool.query(
    'SELECT * FROM executions WHERE id = $1 AND tenant_id = $2',
    [executionId, tenantId]
  );
  if (eRes.rows.length === 0) return;
  const exec = eRes.rows[0];

  if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(exec.status)) return;

  await pool.query(
    `UPDATE executions SET status = 'RUNNING', started_at = COALESCE(started_at, NOW()), updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2`,
    [executionId, tenantId]
  );

  // Load limits from agent version or safe defaults
  let maxSteps = 8;
  let maxToolCalls = 5;
  let maxDurationSec = 60;
  let maxExecutionUsd = 0.5;
  let systemInstructions = 'You are an AgentSphere assistant.';
  let modelName = 'mock-gpt-4o-mini';

  if (exec.agent_version_id) {
    const avRes = await pool.query('SELECT * FROM agent_versions WHERE id = $1', [
      exec.agent_version_id,
    ]);
    if (avRes.rows.length > 0) {
      const av = avRes.rows[0];
      maxSteps = av.max_steps;
      maxToolCalls = av.max_tool_calls;
      maxDurationSec = av.max_duration_sec;
      maxExecutionUsd = Number(av.max_execution_usd);
      systemInstructions = av.system_instructions;
      modelName = av.model_name;
    }
  }

  // Load workflow nodes & edges if workflow execution
  let nodes: Array<{ node_key: string; node_type: string; label: string; config_json: Record<string, unknown> }> = [];
  let edges: Array<{ source_node_key: string; target_node_key: string }> = [];

  if (exec.workflow_version_id) {
    nodes = (
      await pool.query('SELECT * FROM workflow_nodes WHERE workflow_version_id = $1', [
        exec.workflow_version_id,
      ])
    ).rows;
    edges = (
      await pool.query('SELECT * FROM workflow_edges WHERE workflow_version_id = $1', [
        exec.workflow_version_id,
      ])
    ).rows;
  } else {
    nodes = [
      { node_key: 'start', node_type: 'START', label: 'Start', config_json: {} },
      { node_key: 'llm', node_type: 'MODEL_INVOCATION', label: 'Agent Model Call', config_json: { agent_id: exec.agent_id } },
      { node_key: 'end', node_type: 'END', label: 'End', config_json: {} },
    ];
    edges = [
      { source_node_key: 'start', target_node_key: 'llm' },
      { source_node_key: 'llm', target_node_key: 'end' },
    ];
  }

  const nodeMap = new Map(nodes.map((n) => [n.node_key, n]));
  const startNode = nodes.find((n) => n.node_type === 'START');
  if (!startNode) {
    await pool.query(
      `UPDATE executions SET status = 'FAILED', error_message = 'Missing START node', completed_at = NOW() WHERE id = $1`,
      [executionId]
    );
    return;
  }

  // Restore checkpoint if resuming
  let currentKey = startNode.node_key;
  let stepIndex = Number(exec.step_count || 0);
  let toolCallsCount = Number(exec.tool_call_count || 0);
  let totalTokens = Number(exec.total_tokens || 0);
  let totalCostUsd = Number(exec.estimated_cost_usd || 0);
  let contextState: Record<string, unknown> = { input: exec.input_json, retrieved: [], lastOutput: '' };

  if (resumeFromApprovalId) {
    const cpRes = await pool.query(
      `SELECT * FROM execution_checkpoints WHERE execution_id = $1 ORDER BY step_index DESC LIMIT 1`,
      [executionId]
    );
    if (cpRes.rows.length > 0) {
      const cp = cpRes.rows[0].state_json as Record<string, unknown>;
      currentKey = (cp.currentNodeKey as string) || currentKey;
      contextState = (cp.contextState as Record<string, unknown>) || contextState;
    }
  }

  const startTimeMs = Date.now();

  while (currentKey) {
    // Check cancellation
    const fresh = await pool.query('SELECT status FROM executions WHERE id = $1', [executionId]);
    if (fresh.rows[0]?.status === 'CANCELLED') return;

    // Check timeout & step limits
    if ((Date.now() - startTimeMs) / 1000 > maxDurationSec) {
      await pool.query(
        `UPDATE executions SET status = 'TIMED_OUT', error_message = 'Max execution duration exceeded', completed_at = NOW() WHERE id = $1`,
        [executionId]
      );
      return;
    }
    if (stepIndex >= maxSteps) {
      await pool.query(
        `UPDATE executions SET status = 'LIMIT_EXCEEDED', error_message = 'Max workflow steps exceeded', completed_at = NOW() WHERE id = $1`,
        [executionId]
      );
      return;
    }

    const node = nodeMap.get(currentKey);
    if (!node) break;
    stepIndex += 1;
    const stepStart = Date.now();

    if (node.node_type === 'END') {
      await pool.query(
        `INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6, NOW())`,
        [tenantId, executionId, stepIndex, node.node_key, node.node_type, JSON.stringify({ finalOutput: contextState.lastOutput })]
      );
      await pool.query(
        `UPDATE executions
         SET status = 'COMPLETED', output_json = $1, step_count = $2, tool_call_count = $3,
             total_tokens = $4, estimated_cost_usd = $5, completed_at = NOW(), updated_at = NOW()
         WHERE id = $6`,
        [
          JSON.stringify({ answer: contextState.lastOutput, retrievedCount: (contextState.retrieved as unknown[]).length }),
          stepIndex,
          toolCallsCount,
          totalTokens,
          totalCostUsd,
          executionId,
        ]
      );
      return;
    }

    if (node.node_type === 'KNOWLEDGE_RETRIEVAL') {
      const queryText = String((exec.input_json as Record<string, unknown>)?.query || 'overview');
      const gwRes = await fetch(`${AI_GATEWAY_URL}/v1/documents/retrieve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': SERVICE_AUTH_SECRET,
        },
        body: JSON.stringify({
          tenant_id: tenantId,
          query: queryText,
          knowledge_source_id: (node.config_json?.knowledge_source_id as string) || null,
          top_k: Number(node.config_json?.top_k || 3),
        }),
      });
      const data = gwRes.ok ? ((await gwRes.json()) as { results: unknown[] }) : { results: [] };
      contextState.retrieved = data.results;
      await pool.query(
        `INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, latency_ms, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6, $7, NOW())`,
        [tenantId, executionId, stepIndex, node.node_key, node.node_type, JSON.stringify(data), Date.now() - stepStart]
      );
    } else if (node.node_type === 'MODEL_INVOCATION') {
      const quota = await reserveTenantQuota(pool, tenantId, 500, 0.01);
      if (!quota.allowed || totalCostUsd >= maxExecutionUsd) {
        await pool.query(
          `UPDATE executions SET status = 'LIMIT_EXCEEDED', error_message = $1, completed_at = NOW() WHERE id = $2`,
          [quota.reason || 'Execution spending limit exceeded', executionId]
        );
        return;
      }

      const queryText = String((exec.input_json as Record<string, unknown>)?.query || 'Hello');
      const gwRes = await fetch(`${AI_GATEWAY_URL}/v1/inference/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': SERVICE_AUTH_SECRET,
          'X-Correlation-Id': exec.correlation_id,
        },
        body: JSON.stringify({
          tenant_id: tenantId,
          provider_type: 'MOCK',
          model: modelName,
          messages: [
            { role: 'system', content: systemInstructions },
            { role: 'user', content: queryText },
          ],
        }),
      });
      if (!gwRes.ok) {
        await reconcileTenantQuota(pool, tenantId, executionId, exec.agent_id, 500, 0.01, 0, 0, 0, modelName, 'MOCK', exec.correlation_id);
        await pool.query(
          `UPDATE executions SET status = 'FAILED', error_message = 'Model gateway failed', completed_at = NOW() WHERE id = $1`,
          [executionId]
        );
        return;
      }
      const resp = (await gwRes.json()) as {
        content: string;
        input_tokens: number;
        output_tokens: number;
        total_tokens: number;
        estimated_cost_usd: number;
      };
      totalTokens += resp.total_tokens;
      totalCostUsd += resp.estimated_cost_usd;
      contextState.lastOutput = resp.content;

      await reconcileTenantQuota(
        pool,
        tenantId,
        executionId,
        exec.agent_id,
        500,
        0.01,
        resp.input_tokens,
        resp.output_tokens,
        resp.estimated_cost_usd,
        modelName,
        'MOCK',
        exec.correlation_id
      );

      await pool.query(
        `INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, tokens_used, cost_usd, latency_ms, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6, $7, $8, $9, NOW())`,
        [tenantId, executionId, stepIndex, node.node_key, node.node_type, JSON.stringify({ content: resp.content }), resp.total_tokens, resp.estimated_cost_usd, Date.now() - stepStart]
      );
    } else if (node.node_type === 'TOOL_INVOCATION') {
      if (toolCallsCount >= maxToolCalls) {
        await pool.query(
          `UPDATE executions SET status = 'LIMIT_EXCEEDED', error_message = 'Max tool calls exceeded', completed_at = NOW() WHERE id = $1`,
          [executionId]
        );
        return;
      }
      const toolId = node.config_json?.tool_id as string;
      const toolRes = await pool.query(
        'SELECT * FROM tools WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL',
        [toolId, tenantId]
      );
      if (toolRes.rows.length === 0) {
        await pool.query(
          `UPDATE executions SET status = 'FAILED', error_message = 'Tool not found or unauthorized', completed_at = NOW() WHERE id = $1`,
          [executionId]
        );
        return;
      }
      const tool = toolRes.rows[0];

      // Check agent allowlist if agent_id is set
      if (exec.agent_id) {
        const permRes = await pool.query(
          `SELECT is_allowed FROM agent_tool_permissions
           WHERE tenant_id = $1 AND agent_id = $2 AND tool_id = $3`,
          [tenantId, exec.agent_id, tool.id]
        );
        if (permRes.rows.length === 0 || !permRes.rows[0].is_allowed) {
          await pool.query(
            `UPDATE executions SET status = 'FAILED', error_message = 'Unauthorized tool call blocked by server policy', completed_at = NOW() WHERE id = $1`,
            [executionId]
          );
          return;
        }
      }

      // Human approval gate
      if (tool.requires_approval && !resumeFromApprovalId) {
        await pool.query(
          `INSERT INTO execution_checkpoints (tenant_id, execution_id, step_index, state_json, checkpoint_type)
           VALUES ($1, $2, $3, $4, 'AWAITING_APPROVAL')`,
          [tenantId, executionId, stepIndex - 1, JSON.stringify({ currentNodeKey: node.node_key, contextState })]
        );
        await pool.query(
          `INSERT INTO approval_requests (tenant_id, execution_id, step_index, tool_id, requested_by, proposed_action, proposed_params_json)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            tenantId,
            executionId,
            stepIndex,
            tool.id,
            exec.triggered_by,
            `Execute tool ${tool.name}`,
            JSON.stringify({ title: 'Workflow Escalation', description: String(contextState.lastOutput || 'Escalated ticket') }),
          ]
        );
        await pool.query(
          `UPDATE executions SET status = 'AWAITING_APPROVAL', step_count = $1, total_tokens = $2, estimated_cost_usd = $3, updated_at = NOW() WHERE id = $4`,
          [stepIndex - 1, totalTokens, totalCostUsd, executionId]
        );
        return;
      }

      // Idempotent tool execution
      const idempKey = `${executionId}:${stepIndex}:${tool.id}`;
      let toolResult: Record<string, unknown> = { status: 'OK' };
      if (tool.tool_type === 'SANDBOX_TICKET') {
        const tRes = await pool.query(
          `INSERT INTO sandbox_tickets (tenant_id, execution_id, title, priority, description)
           VALUES ($1, $2, $3, 'HIGH', $4) RETURNING id, status`,
          [tenantId, executionId, 'Workflow Support Ticket', String(contextState.lastOutput || 'Automated ticket')]
        );
        toolResult = tRes.rows[0];
      } else if (tool.tool_type === 'WEBHOOK_HTTP' && tool.endpoint_url) {
        const sig = crypto.createHmac('sha256', WEBHOOK_SIGNING_SECRET).update(idempKey).digest('hex');
        toolResult = { signed: true, signaturePrefix: sig.slice(0, 12) };
      }

      await pool.query(
        `INSERT INTO tool_calls (tenant_id, execution_id, step_index, tool_id, idempotency_key, status, arguments_json, result_json, duration_ms)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6, $7, $8)
         ON CONFLICT (execution_id, step_index, idempotency_key) DO NOTHING`,
        [tenantId, executionId, stepIndex, tool.id, idempKey, JSON.stringify({}), JSON.stringify(toolResult), Date.now() - stepStart]
      );
      toolCallsCount += 1;
      await pool.query(
        `INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, latency_ms, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6, $7, NOW())`,
        [tenantId, executionId, stepIndex, node.node_key, node.node_type, JSON.stringify(toolResult), Date.now() - stepStart]
      );
    } else {
      // START / TRANSFORM / PROMPT_FORMAT
      await pool.query(
        `INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', '{}'::jsonb, NOW())`,
        [tenantId, executionId, stepIndex, node.node_key, node.node_type]
      );
    }

    resumeFromApprovalId = undefined;
    const nextEdge = edges.find((e) => e.source_node_key === currentKey);
    currentKey = nextEdge ? nextEdge.target_node_key : '';
  }
}
