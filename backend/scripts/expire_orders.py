"""Annule les commandes restées « En attente » plus de 24 h (même règle que la tâche de l'API).

    python -m scripts.expire_orders

Utile si la tâche intégrée est désactivée (ORDER_EXPIRY_INTERVAL_SECONDS=0) et remplacée par un cron.
"""
from app.jobs import run_order_expiry

refs = run_order_expiry()
print(f"{len(refs)} commande(s) annulée(s)" + (f" : {', '.join(refs)}" if refs else "."))
