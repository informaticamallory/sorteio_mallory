"""Mes de aniversario do participante (filtro do Credenciamento)

  * participants.mes_nascimento: so o MES (1 a 12), sem dia nem ano, vindo da
    coluna de nascimento da planilha. Decisao do cliente (30/11/2026): filtrar
    os aniversariantes do mes no Credenciamento. A data completa continua
    nunca gravada (so o codigo HMAC de conferencia).

Coluna nova, anulavel, com CHECK, criada com ALTER TABLE ADD COLUMN (sem
recriar a tabela participants). Fica vazia ate a planilha ser reimportada com
"Completar CPF e nascimento". Nenhum dado existente e alterado.

Revision ID: 0023
Revises: 0022
Create Date: 2026-11-30

"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CHECK = "mes_nascimento IS NULL OR (mes_nascimento >= 1 AND mes_nascimento <= 12)"


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        op.execute(
            "ALTER TABLE participants ADD COLUMN mes_nascimento INTEGER "
            f"CONSTRAINT ck_participants_mes_nascimento CHECK ({CHECK})"
        )
    else:
        op.add_column("participants", sa.Column("mes_nascimento", sa.Integer(), nullable=True))
        op.create_check_constraint("ck_participants_mes_nascimento", "participants", CHECK)


def downgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        op.execute("ALTER TABLE participants DROP COLUMN mes_nascimento")
    else:
        op.drop_constraint("ck_participants_mes_nascimento", "participants", type_="check")
        op.drop_column("participants", "mes_nascimento")
