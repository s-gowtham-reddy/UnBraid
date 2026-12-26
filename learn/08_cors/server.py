import threading
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

api = FastAPI()
api.add_middleware(CORSMiddleware, allow_origins=["http://localhost:8021"], allow_methods=["GET"])
site = FastAPI()


@api.get("/hello")
def hello():
    return {"message": "The browser let this through because port 8021 is on the list."}


@site.get("/")
def page():
    return FileResponse(Path(__file__).with_name("page.html"))


if __name__ == "__main__":
    threading.Thread(target=uvicorn.run, args=(api,), kwargs={"port": 8020, "log_level": "warning"}, daemon=True).start()
    print("Open http://localhost:8021")
    uvicorn.run(site, port=8021, log_level="warning")
