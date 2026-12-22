"""Cross-platform PostgreSQL migration & seed runner using psql."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIGRATIONS_DIR = ROOT / "migrations"
SEEDS_DIR = ROOT / "seeds"


def find_psql() -> str:
    default_win = r"C:\Program Files\PostgreSQL\18\bin\psql.exe"
    if os.path.exists(default_win):
        return default_win
    return "psql"


def run_sql_file(psql: str, db_url: str, path: Path) -> None:
    print(f"Applying {path.name}...")
    res = subprocess.run(
        [psql, db_url, "-v", "ON_ERROR_STOP=1", "-f", str(path)],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        print(res.stdout)
        print(res.stderr, file=sys.stderr)
        sys.exit(res.returncode)
    print(f"  OK: {path.name}")


def main() -> None:
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("ERROR: DATABASE_URL environment variable is required.", file=sys.stderr)
        sys.exit(1)

    psql = find_psql()
    for sql_file in sorted(MIGRATIONS_DIR.glob("*.sql")):
        run_sql_file(psql, db_url, sql_file)

    if "--seed" in sys.argv:
        for seed_file in sorted(SEEDS_DIR.glob("*.sql")):
            run_sql_file(psql, db_url, seed_file)

    print("Database migration completed.")


if __name__ == "__main__":
    main()
