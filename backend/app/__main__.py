import argparse
import logging

import uvicorn

from .config import Settings
from .main import create_app


def main() -> None:
    parser = argparse.ArgumentParser(prog="unbraid")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    settings = Settings.from_env()
    if args.host not in ("0.0.0.0", "::") and args.host not in settings.allowed_hosts:
        settings.allowed_hosts.append(args.host)
    uvicorn.run(create_app(settings), host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
