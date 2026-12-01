"""Chennai - Egmore's new phone number: +91 73387 20077

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-01 12:00:00

The client's new number for Egmore (1 Dec 2026) replaces +91 73388 20077 on the Egmore store and as Chennai's own number
(shown for a store without one). Only a number still at the old one changes, so one already edited in the admin stays as
it is; downgrade puts the old one back the same way.
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '0007'
down_revision: str | Sequence[str] | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = '+91 73388 20077'
NEW = '+91 73387 20077'


def _change(frm: str, to: str) -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, phone, stores FROM showrooms WHERE city = 'Chennai'")).all()
    for id_, phone, stores in rows:
        new_phone = to if phone == frm else phone
        new_stores = [
            {**store, 'phone': to} if store.get('name') == 'Egmore' and store.get('phone') == frm else store
            for store in stores or []
        ]
        if new_phone != phone or new_stores != (stores or []):
            bind.execute(
                sa.text('UPDATE showrooms SET phone = :phone, stores = CAST(:stores AS jsonb) WHERE id = :id'),
                {'id': id_, 'phone': new_phone, 'stores': json.dumps(new_stores, ensure_ascii=False)},
            )


def upgrade() -> None:
    _change(OLD, NEW)


def downgrade() -> None:
    _change(NEW, OLD)
