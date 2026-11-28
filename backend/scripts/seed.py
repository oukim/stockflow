"""Données de démonstration reprises de la maquette « StockFlow ».

    python -m scripts.seed            # refuse si la base contient déjà des comptes
    python -m scripts.seed --reset    # vide toutes les tables puis recharge

Comptes créés (mot de passe commun : demo1234) :
    yassine.b     gérant
    sara.idrissi  vendeuse (produits + commandes)
    mehdi.alaoui  vendeur  (produits + commandes)
    rim.haddad    vendeuse (produits + commandes + marges)
    walid.naciri  vendeur  suspendu

L'historique (avril → aujourd'hui) est généré de façon déterministe pour que
le dashboard, les ventes et l'équipe aient des chiffres réalistes. Il est
inséré directement (sans mouvements de stock) ; les stocks finaux sont ensuite
fixés aux valeurs de la maquette.
"""
import random
import sys
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select, text

from app.config import get_settings
from app.database import Base, SessionLocal
from app.enums import SOURCE_LABELS, OrderEventType, OrderSource, OrderStatus, Role, StockReason, UserStatus
from app.models import (
    ActivityLog,
    Category,
    Order,
    OrderEvent,
    OrderItem,
    Product,
    ShopSettings,
    StockMovement,
    User,
    Variant,
)
from app.security import hash_password
from app.services.stats import tz

PASSWORD = "demo1234"
rng = random.Random(42)
# Tirage séparé (vendeur qui traite la commande d'un collègue) : ne décale pas les autres données de démo
rng_proc = random.Random(7)
TZ = tz()
NOW = datetime.now(TZ)

HEX = {"Sable": "#D9C4A3", "Noir": "#221F1C", "Blanc": "#F5F2ED", "Terracotta": "#C2410C",
       "Olive": "#6E7355", "Bleu": "#3B5B7A", "Écru": "#EDE3D1"}

CATEGORIES = ["Sweats", "Chemises", "Pantalons", "Robes", "T-shirts", "Vestes", "Jupes", "Pulls"]

# nom, catégorie, sku, achat, vente, tailles, couleurs, stock final (maquette), poids de vente
PRODUCTS = [
    ("Hoodie oversize Nomade", "Sweats", "SF-HOO-001", 145, 349, ["M", "L", "XL"], ["Sable", "Noir"], 42, 64),
    ("Chemise en lin Tanger", "Chemises", "SF-CHE-002", 120, 299, ["S", "M", "L", "XL"], ["Blanc", "Sable", "Bleu"], 8, 20),
    ("Jean straight Atlas", "Pantalons", "SF-JEA-003", 160, 399, ["36", "38", "40", "42", "44"], ["Bleu", "Noir"], 0, 33),
    ("Robe midi Zellige", "Robes", "SF-ROB-004", 175, 449, ["XS", "S", "M", "L"], ["Terracotta", "Olive", "Noir"], 23, 41),
    ("T-shirt coton Basique", "T-shirts", "SF-TSH-005", 45, 139, ["XS", "S", "M", "L", "XL"],
     ["Blanc", "Noir", "Sable", "Olive", "Terracotta", "Bleu"], 116, 58),
    ("Veste denim Medina", "Vestes", "SF-VES-006", 210, 529, ["M", "L", "XL"], ["Bleu"], 5, 14),
    ("Jupe plissée Safi", "Jupes", "SF-JUP-007", 95, 249, ["S", "M", "L"], ["Noir", "Sable"], 31, 27),
    ("Pull maille Rif", "Pulls", "SF-PUL-008", 130, 329, ["S", "M", "L", "XL"], ["Écru", "Olive", "Noir"], 12, 22),
]

SELLERS = [
    ("Sara Idrissi", "sara.idrissi", "06 11 22 33 44", UserStatus.active, {}, 0.80),
    ("Mehdi Alaoui", "mehdi.alaoui", "06 22 33 44 55", UserStatus.active, {}, 0.68),
    ("Rim Haddad", "rim.haddad", "06 33 44 55 66", UserStatus.active, {}, 0.76),
    ("Walid Naciri", "walid.naciri", "06 44 55 66 77", UserStatus.suspended, {}, 0.55),
]

CITIES = ["Casablanca"] * 6 + ["Rabat"] * 3 + ["Marrakech"] * 3 + ["Tanger"] * 2 + ["Fès"] * 2 + [
    "Agadir", "Meknès", "Oujda", "Kénitra", "Tétouan", "El Jadida", "Safi", "Nador"]
FIRST = ["Salma", "Omar", "Nadia", "Youssef", "Imane", "Karim", "Hind", "Anas", "Hajar", "Amine", "Sanaa",
         "Hamza", "Khadija", "Reda", "Meryem", "Othmane", "Zineb", "Ayoub", "Ghita", "Mehdi", "Houda", "Ilyas"]
LAST = ["Bennani", "Chraibi", "Elmrani", "Lahlou", "Tazi", "Sefrioui", "Amrani", "Berrada", "Ouazzani",
        "Alami", "Fassi", "Kettani", "Benjelloun", "Sqalli", "Idrissi", "Tahiri", "Naciri", "Bouzidi"]
SOURCES = [OrderSource.instagram] * 5 + [OrderSource.tiktok] * 3 + [OrderSource.whatsapp] * 2 + [OrderSource.website] * 2


def reset(db) -> None:
    tables = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
    db.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    db.execute(text("ALTER SEQUENCE order_number_seq RESTART WITH 4001"))
    db.commit()


def phone() -> str:
    return "06" + "".join(str(rng.randint(0, 9)) for _ in range(8))


def make_order(db, *, seller, created, status, source, lines, variants_by_product, customer=None,
               city=None, fee=Decimal(30), discount=Decimal(0), address=None, processor=None):
    """`processor` : qui a confirmé / annulé la commande (par défaut, son créateur)."""
    name = customer or f"{rng.choice(FIRST)} {rng.choice(LAST)}"
    o = Order(status=status, source=source, customer_name=name, customer_phone=phone(),
              city=city or rng.choice(CITIES), address=address, delivery_fee=fee, discount=discount,
              seller_id=seller.id if seller else None, created_at=created, updated_at=created)
    subtotal = cost = Decimal(0)
    for p, qty, (size, color) in lines:
        v = variants_by_product[p.id][(size, color)]
        o.items.append(OrderItem(variant_id=v.id, product_id=p.id, product_name=p.name, size=size, color=color,
                                 quantity=qty, unit_price=p.sell_price, unit_cost=p.buy_price))
        subtotal += p.sell_price * qty
        cost += p.buy_price * qty
    o.subtotal, o.cost_total, o.total = subtotal, cost, subtotal + fee - discount
    uid = seller.id if seller else None
    puid = processor.id if processor else uid
    if status != OrderStatus.pending:
        o.processed_by_id = puid
    o.events.append(OrderEvent(type=OrderEventType.created, label=f"Commande reçue — {SOURCE_LABELS[source]}",
                               to_status="pending", user_id=uid, created_at=created))
    t = created
    if status != OrderStatus.pending:
        t = created + timedelta(minutes=rng.randint(20, 300))
        if status == OrderStatus.cancelled:
            if rng.random() < 0.5:
                o.events.append(OrderEvent(type=OrderEventType.call_no_answer,
                                           label="Appel de confirmation — sans réponse", user_id=uid, created_at=t))
            o.cancelled_at = t + timedelta(hours=rng.randint(1, 20))
            o.cancel_reason = rng.choice(["Client injoignable", "Client a changé d'avis", "Doublon", "Adresse erronée"])
            o.events.append(OrderEvent(type=OrderEventType.status_change, label=f"Annulée — {o.cancel_reason}",
                                       from_status="pending", to_status="cancelled", user_id=puid,
                                       created_at=o.cancelled_at))
            o.updated_at = o.cancelled_at
        else:
            o.confirmed_at = t
            o.events.append(OrderEvent(type=OrderEventType.status_change, label="Confirmée",
                                       from_status="pending", to_status="confirmed", user_id=puid, created_at=t))
            o.updated_at = t
            if status in (OrderStatus.delivered, OrderStatus.returned):
                d = t + timedelta(days=rng.randint(1, 3), hours=rng.randint(0, 8))
                if status == OrderStatus.delivered or rng.random() < 0.5:
                    o.delivered_at = d
                    o.events.append(OrderEvent(type=OrderEventType.status_change, label="Livrée",
                                               from_status="confirmed", to_status="delivered", user_id=uid,
                                               created_at=d))
                o.updated_at = d
                if status == OrderStatus.returned:
                    r = d + timedelta(days=rng.randint(0, 3))
                    o.returned_at = r
                    o.events.append(OrderEvent(type=OrderEventType.status_change, label="Retournée",
                                               from_status="delivered" if o.delivered_at else "confirmed",
                                               to_status="returned", user_id=uid, created_at=r))
                    o.updated_at = r
    # Rien dans le futur : on « recule » le statut si une étape n'a pas encore eu lieu
    now = datetime.now(TZ)
    if o.returned_at and o.returned_at > now:
        o.status, o.returned_at = OrderStatus.delivered if o.delivered_at else OrderStatus.confirmed, None
    if o.delivered_at and o.delivered_at > now:
        o.status, o.delivered_at = OrderStatus.confirmed, None
    if o.confirmed_at and o.confirmed_at > now:
        o.status, o.confirmed_at = OrderStatus.pending, None
    if o.cancelled_at and o.cancelled_at > now:
        o.status, o.cancelled_at, o.cancel_reason = OrderStatus.pending, None, None
    o.events = [e for e in o.events if e.created_at <= now]
    o.updated_at = max(e.created_at for e in o.events)
    db.add(o)
    return o


def main(argv: list[str]) -> None:
    # Comptes au mot de passe connu, et --reset efface tout : interdit en production.
    if get_settings().is_production:
        print(
            "Refusé : APP_ENV=production. Le script de démo crée des comptes au mot de passe connu "
            "et --reset efface toutes les données. Il ne doit jamais être lancé en production.",
            file=sys.stderr,
        )
        raise SystemExit(1)
    db = SessionLocal()
    if "--reset" in argv:
        reset(db)
    elif db.scalar(select(func.count()).select_from(User)):
        print("La base contient déjà des comptes. Relancez avec --reset pour tout recharger.")
        return

    db.add(ShopSettings(id=1, shop_name="StockFlow", currency="MAD", low_stock_threshold=10,
                        default_delivery_fee=Decimal(30)))
    pwd = hash_password(PASSWORD)
    manager = User(full_name="Yassine B.", username="yassine.b", phone="06 00 11 22 33", role=Role.manager,
                   password_hash=pwd, can_delete_products=True)
    db.add(manager)
    sellers, conf_rate = [], {}
    for name, username, tel, status, perms, rate in SELLERS:
        u = User(full_name=name, username=username, phone=tel, role=Role.seller, status=status,
                 password_hash=pwd, can_edit_products=True, can_manage_orders=True, can_delete_products=False,
                 **perms)
        db.add(u)
        sellers.append(u)
        conf_rate[username] = rate
    cats = {n: Category(name=n, position=i) for i, n in enumerate(CATEGORIES)}
    db.add_all(cats.values())
    db.flush()

    products, variants_by_product, weights = [], {}, []
    for name, cat, sku, buy, sell, sizes, colors, final_stock, weight in PRODUCTS:
        p = Product(name=name, sku=sku, category_id=cats[cat].id, buy_price=Decimal(buy), sell_price=Decimal(sell))
        for s in sizes:
            for c in colors:
                p.variants.append(Variant(size=s, color=c, color_hex=HEX.get(c), stock=0))
        db.add(p)
        products.append((p, final_stock))
        weights.append(weight)
    db.flush()
    for p, _ in products:
        variants_by_product[p.id] = {(v.size, v.color): v for v in p.variants}

    # ------------------------------------------------------------ historique
    start = (NOW - timedelta(days=175)).replace(hour=9, minute=0, second=0, microsecond=0)
    active_sellers = [s for s in sellers]
    day = start
    n = 0
    while day.date() < NOW.date():
        progress = (day - start).days / 175
        per_day = int(9 + progress * 9 + rng.uniform(-2, 3))
        for _ in range(per_day):
            seller = rng.choices(active_sellers, weights=[36, 30, 24, 10])[0]
            if seller.status == UserStatus.suspended and day > NOW - timedelta(days=20):
                seller = sellers[0]
            created = day + timedelta(minutes=rng.randint(0, 12 * 60))
            age = (NOW - created).days
            rate = conf_rate[seller.username]
            if rng.random() < rate:
                if age <= 2:
                    status = rng.choice([OrderStatus.confirmed, OrderStatus.confirmed, OrderStatus.delivered])
                else:
                    status = OrderStatus.returned if rng.random() < 0.07 else OrderStatus.delivered
            else:
                status = OrderStatus.cancelled
            k = 1 if rng.random() < 0.7 else 2
            lines = []
            for p, _ in rng.choices(products, weights=weights, k=k):
                if any(l[0].id == p.id for l in lines):
                    continue
                combo = rng.choice(list(variants_by_product[p.id]))
                lines.append((p, 1 if rng.random() < 0.8 else rng.randint(2, 3), combo))
            discount = Decimal(rng.choice([0, 0, 0, 0, 20, 30]))
            # Environ 1 commande sur 8 est confirmée ou annulée par un collègue (taux partagé 50/50)
            processor = None
            if rng_proc.random() < 0.12:
                processor = rng_proc.choice([s for s in sellers if s is not seller and s.status == UserStatus.active])
            make_order(db, seller=seller, created=created, status=status, source=rng.choice(SOURCES),
                       lines=lines, variants_by_product=variants_by_product, discount=discount,
                       processor=processor)
            n += 1
        day += timedelta(days=1)
    db.flush()

    # --------------------------------------------- commandes de la maquette
    P = {p.name: p for p, _ in products}
    sara, mehdi, rim = sellers[0], sellers[1], sellers[2]
    demo = [
        ("Salma Bennani", "Casablanca", [("Hoodie oversize Nomade", 1, ("M", "Sable"))], OrderStatus.pending, timedelta(minutes=40), sara),
        ("Omar Chraibi", "Rabat", [("Jean straight Atlas", 1, ("40", "Bleu")), ("T-shirt coton Basique", 2, ("L", "Blanc"))], OrderStatus.pending, timedelta(hours=1), mehdi),
        ("Nadia Elmrani", "Marrakech", [("Robe midi Zellige", 1, ("S", "Terracotta"))], OrderStatus.pending, timedelta(hours=2), rim),
    ]
    demo_orders = []
    for name, city, lines, status, ago, seller in demo:
        demo_orders.append(make_order(db, seller=seller, created=NOW - ago, status=status, source=OrderSource.instagram,
                       lines=[(P[pn], q, c) for pn, q, c in lines], variants_by_product=variants_by_product,
                       customer=name, city=city, address="Rue Ibn Batouta, imm. 14, apt 3"))
    db.flush()
    # Suivi détaillé sur la première commande en attente (panneau détail)
    o = demo_orders[0]
    o.events.append(OrderEvent(type=OrderEventType.call_no_answer, label="1er appel de confirmation — sans réponse",
                               user_id=sara.id, created_at=NOW - timedelta(minutes=20)))
    o.events.append(OrderEvent(type=OrderEventType.call_scheduled, label="2e appel programmé", user_id=sara.id,
                               scheduled_at=NOW + timedelta(hours=2), created_at=NOW - timedelta(minutes=19)))
    db.flush()

    # ------------------------------------------- stocks finaux (maquette)
    for p, final in products:
        vs = list(p.variants)
        base, rest = divmod(final, len(vs))
        for i, v in enumerate(vs):
            v.stock = base + (1 if i < rest else 0)
            if v.stock:
                db.add(StockMovement(variant_id=v.id, delta=v.stock, stock_after=v.stock,
                                     reason=StockReason.initial, user_id=manager.id, note="Inventaire initial"))

    # ------------------------------------------------------ journal activité
    for msg, who, minutes in [
        ("Produit créé — Jupe plissée Safi", sara, 60 * 18),
        ("Stock ajusté — T-shirt coton Basique +40", rim, 95),
        ("Vente enregistrée — Hoodie oversize Nomade ×1", mehdi, 42),
    ]:
        db.add(ActivityLog(user_id=who.id, action="seed", message=msg, created_at=NOW - timedelta(minutes=minutes)))

    db.commit()
    total = db.scalar(select(func.count()).select_from(Order))
    print(f"OK — {len(products)} produits, {len(sellers) + 1} comptes, {total} commandes. Mot de passe : {PASSWORD}")


if __name__ == "__main__":
    main(sys.argv[1:])
