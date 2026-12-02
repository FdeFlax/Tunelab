"""Retira los mensajes de actividad; conserva mediciones y muestras."""
from alembic import op
import sqlalchemy as sa

revision = "b714e52c930a"
down_revision = "0a63de149258"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_table("eventos_medicion")


def downgrade():
    # Recupera la estructura anterior, no los mensajes eliminados.
    op.create_table(
        "eventos_medicion",
        sa.Column("id", sa.Integer(), autoincrement=True, primary_key=True),
        sa.Column("medicion_id", sa.Integer(), sa.ForeignKey("mediciones.id")),
        sa.Column("ensayo_id", sa.Integer(), sa.ForeignKey("ensayos.id")),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("mensaje", sa.Text(), nullable=False),
        sa.Column("creado_en", sa.DateTime(), nullable=False),
    )
