import tempfile
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile

LIMIT = 60 * 1024 * 1024
app = FastAPI()


@app.post("/upload")
async def upload(file: UploadFile = File(...)):
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "upload"
        size = 0
        with target.open("wb") as handle:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > LIMIT:
                    raise HTTPException(413, "Too large")
                handle.write(chunk)
        return {"name_you_sent": file.filename, "bytes": size, "saved_as": target.name}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8010)
