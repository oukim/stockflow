"""marges et prix d'achat réservés au gérant : suppression de users.can_view_margins

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-12 10:10:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0004'
down_revision: Union[str, None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column('users', 'can_view_margins')


def downgrade() -> None:
    # Recréée à false pour tous : les droits accordés avant la 1.0.2 ne sont pas restaurés.
    op.add_column('users', sa.Column('can_view_margins', sa.Boolean(), server_default=sa.false(), nullable=False))
