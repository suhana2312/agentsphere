import { test, expect } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';

test.describe('AgentSphere E2E Flows', () => {
  test('login, dashboard, navigation, and logout', async ({ page }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel('Email Address').fill('owner@orga.example.com');
    await page.getByLabel('Password').fill('DemoPass123!');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Platform Overview')).toBeVisible();
    await page.getByRole('link', { name: 'Agent Builder' }).click();
    await expect(page.getByText('Create New Agent')).toBeVisible();

    await page.getByRole('link', { name: 'Billing Sim' }).click();
    await expect(page.getByText('Subscription & Billing Simulation')).toBeVisible();

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page.getByText('Sign in to AgentSphere')).toBeVisible();
  });
});
