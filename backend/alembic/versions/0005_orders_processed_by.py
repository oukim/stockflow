"""orders.processed_by_id : qui a confirmé ou annulé la commande en attente

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-12 10:20:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0005'
down_revision: Union[str, None] = '0004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Historique : auteur du dernier changement de statut depuis « En attente » (NULL si automatique).
# Les commandes encore en attente ne sont pas traitées et restent à NULL.
BACKFILL = """
UPDATE orders AS o
SET processed_by_id = e.user_id
FROM (
    SELECT DISTINCT ON (order_id) order_id, user_id
    FROM order_events
    WHERE type = 'status_change' AND from_status = 'pending'
    ORDER BY order_id, created_at DESC, id DESC
) AS e
WHERE e.order_id = o.id AND o.status <> 'pending'
"""


def upgrade() -> None:
    op.add_column('orders', sa.Column('processed_by_id', sa.Integer(), nullable=True))
    op.create_foreign_key('orders_processed_by_id_fkey', 'orders', 'users', ['processed_by_id'], ['id'],
                          ondelete='SET NULL')
    op.create_index(op.f('ix_orders_processed_by_id'), 'orders', ['processed_by_id'], unique=False)
    op.execute(BACKFILL)


def downgrade() -> None:
    op.drop_index(op.f('ix_orders_processed_by_id'), table_name='orders')
    op.drop_constraint('orders_processed_by_id_fkey', 'orders', type_='foreignkey')
    op.drop_column('orders', 'processed_by_id')
