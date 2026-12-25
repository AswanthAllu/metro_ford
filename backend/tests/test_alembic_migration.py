import ast
from pathlib import Path


def test_initial_migration_has_upgrade_and_downgrade() -> None:
    migration_path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "0001_initial_schema.py"
    )
    assert migration_path.exists()

    source = migration_path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(migration_path))

    functions = {
        node.name for node in tree.body if isinstance(node, ast.FunctionDef)
    }
    assert "upgrade" in functions
    assert "downgrade" in functions
    assert 'revision: str = "0001_initial_schema"' in source
