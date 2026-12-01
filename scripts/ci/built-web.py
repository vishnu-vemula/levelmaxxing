"""Open the candidate files in Chromium with a disposable HTTPS origin and profile."""
import base64
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import ssl
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread


def openssl(*args, data=None):
    return subprocess.run(["openssl", *args], input=data, check=True, capture_output=True).stdout


def check(directory, expected, scratch, tls, trusted_key):
    handler = partial(SimpleHTTPRequestHandler, directory=directory)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            page = subprocess.run([
                "google-chrome", "--headless=new", "--disable-gpu", "--no-first-run",
                "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                "--ignore-certificate-errors-spki-list=" + trusted_key,
                "--user-data-dir=" + str(scratch / Path(directory).parent.name),
                "--virtual-time-budget=12000", "--dump-dom", f"https://127.0.0.1:{server.server_port}/",
            ], check=True, timeout=50, capture_output=True, text=True)
            if expected not in page.stdout or 'name="email"' not in page.stdout:
                raise RuntimeError(f"{directory} did not render its sign-in form.")
        finally:
            server.shutdown()
            thread.join()


with TemporaryDirectory() as tmp:
    scratch = Path(tmp)
    key, cert = scratch / "key.pem", scratch / "cert.pem"
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-subj", "/CN=localhost", "-keyout", key, "-out", cert)
    public_der = openssl("pkey", "-in", key, "-pubout", "-outform", "DER")
    pin = base64.b64encode(hashlib.sha256(public_der).digest()).decode()
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    check("web/dist", "Welcome back", scratch, tls, pin)
    check("backend/admin/dist", "Work email", scratch, tls, pin)
