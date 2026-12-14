"""Lecturas (GET) contra la API de BBVA con la credencial del .env. No sube nada."""
import os, sys, json
from google.oauth2 import service_account
from google.auth.transport.requests import Request
import requests

base = os.environ["AR_BASE_URL"].rstrip("/")
info = json.load(open("/secrets/" + os.path.basename(os.environ["AR_CREDENTIALS_FILE"])))
creds = service_account.Credentials.from_service_account_info(info, scopes=[os.environ.get("AR_SCOPE") or "email"])
creds.refresh(Request())
headers = {
    "Authorization": "Bearer " + creds.token,
    "Requestor": os.environ["AR_REQUESTOR_EMAIL"],
    "X-BBVA-AppId": os.environ.get("AR_APP_ID") or info["client_id"],
}
for path in sys.argv[1:]:
    r = requests.get(base + path, headers=headers, timeout=60)
    print(f"GET {path} -> {r.status_code}: {r.text[:600]!r}")
