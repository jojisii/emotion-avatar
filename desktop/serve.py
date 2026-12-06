"""Start one local service with the settings supplied by the desktop launcher."""
import argparse
import os

import certifi
import uvicorn


if __name__ == "__main__":
    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
    parser = argparse.ArgumentParser()
    parser.add_argument("service", choices=("api", "f5"))
    parser.add_argument("port", type=int)
    args = parser.parse_args()
    module = {"api": "emotion_api:app", "f5": "tts_service.f5_app:app"}[args.service]
    uvicorn.run(module, host="127.0.0.1", port=args.port, proxy_headers=False)
