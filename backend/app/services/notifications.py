"""Envoi des identifiants vendeur par SMS (« Il recevra ses identifiants par SMS »).

Aucun fournisseur n'est branché : ConsoleSms écrit le message dans les logs et
renvoie False (non envoyé), l'API retourne donc le mot de passe provisoire au
gérant. Pour brancher un fournisseur (Twilio, Infobip, un opérateur local…),
implémenter SmsSender.send() et le retourner dans get_sms_sender().
"""
import logging
from typing import Protocol

logger = logging.getLogger("sms")


class SmsSender(Protocol):
    def send(self, phone: str, message: str) -> bool: ...


class ConsoleSms:
    def send(self, phone: str, message: str) -> bool:
        logger.info("SMS (non envoyé) à %s : %s", phone, message)
        return False


def get_sms_sender() -> SmsSender:
    return ConsoleSms()
