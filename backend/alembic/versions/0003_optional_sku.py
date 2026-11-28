"""products.sku facultative (nullable, unique quand renseignée)

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-12 10:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0003'
down_revision: Union[str, None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # L'index unique ix_products_sku est conservé : PostgreSQL y accepte plusieurs NULL.
    op.alter_column('products', 'sku', existing_type=sa.String(length=40), nullable=True)


def downgrade() -> None:
    # Les produits sans référence en reçoivent une, unique, avant de rétablir NOT NULL.
    op.execute("UPDATE products SET sku = 'SANS-REF-' || id WHERE sku IS NULL")
    op.alter_column('products', 'sku', existing_type=sa.String(length=40), nullable=False)
