from enum import StrEnum


class Role(StrEnum):
    manager = "manager"
    seller = "seller"


class UserStatus(StrEnum):
    active = "active"
    suspended = "suspended"


class OrderStatus(StrEnum):
    pending = "pending"
    confirmed = "confirmed"
    delivered = "delivered"
    cancelled = "cancelled"
    returned = "returned"


class OrderSource(StrEnum):
    instagram = "instagram"
    tiktok = "tiktok"
    snapchat = "snapchat"
    whatsapp = "whatsapp"
    website = "website"
    phone = "phone"
    other = "other"


class OrderEventType(StrEnum):
    created = "created"
    status_change = "status_change"
    call_no_answer = "call_no_answer"
    call_scheduled = "call_scheduled"
    note = "note"
    edited = "edited"


class StockReason(StrEnum):
    initial = "initial"
    adjustment = "adjustment"
    order_confirmed = "order_confirmed"
    order_released = "order_released"  # confirmée -> annulée / remise en attente
    order_returned = "order_returned"


# Libellés FR (repris de la maquette), exposés via GET /meta
STATUS_LABELS = {
    OrderStatus.pending: "En attente",
    OrderStatus.confirmed: "Confirmée",
    OrderStatus.delivered: "Livrée",
    OrderStatus.cancelled: "Annulée",
    OrderStatus.returned: "Retournée",
}
SOURCE_LABELS = {
    OrderSource.instagram: "Instagram",
    OrderSource.tiktok: "TikTok",
    OrderSource.snapchat: "Snapchat",
    OrderSource.whatsapp: "WhatsApp",
    OrderSource.website: "Site web",
    OrderSource.phone: "Téléphone",
    OrderSource.other: "Autre",
}
EVENT_LABELS = {
    OrderEventType.created: "Commande reçue",
    OrderEventType.status_change: "Changement de statut",
    OrderEventType.call_no_answer: "Appel de confirmation — sans réponse",
    OrderEventType.call_scheduled: "Appel programmé",
    OrderEventType.note: "Note",
    OrderEventType.edited: "Commande modifiée",
}

# Transitions autorisées (Kanban : glisser une carte = demander une transition)
ORDER_TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    OrderStatus.pending: {OrderStatus.confirmed, OrderStatus.cancelled},
    # confirmée → retournée : colis refusé à la porte / retour livreur
    OrderStatus.confirmed: {OrderStatus.delivered, OrderStatus.cancelled, OrderStatus.pending, OrderStatus.returned},
    OrderStatus.delivered: {OrderStatus.returned},
    OrderStatus.cancelled: {OrderStatus.pending},
    OrderStatus.returned: set(),
}

# Statuts pour lesquels la marchandise est sortie du stock
STOCK_OUT_STATUSES = {OrderStatus.confirmed, OrderStatus.delivered}

# Statuts comptés comme « confirmés » dans le taux de confirmation
CONFIRMED_LIKE = {OrderStatus.confirmed, OrderStatus.delivered, OrderStatus.returned}

# Référentiels proposés dans les formulaires (modifiables librement côté produit)
SIZES = ["XS", "S", "M", "L", "XL", "XXL"]
COLORS = [
    {"name": "Sable", "hex": "#D9C4A3"},
    {"name": "Noir", "hex": "#221F1C"},
    {"name": "Blanc", "hex": "#F5F2ED"},
    {"name": "Terracotta", "hex": "#C2410C"},
    {"name": "Olive", "hex": "#6E7355"},
    {"name": "Bleu", "hex": "#3B5B7A"},
]
CURRENCIES = ["MAD", "DZD", "TND", "EUR"]
