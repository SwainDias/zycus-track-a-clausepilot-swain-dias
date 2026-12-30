import os
from pathlib import Path
from uuid import uuid4

import httpx
from fastapi import HTTPException

MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


class Storage:
    def __init__(self):
        url = os.getenv("SUPABASE_URL", "").rstrip("/")
        key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
        self.bucket = os.getenv("SUPABASE_BUCKET", "contracts")
        if bool(url) != bool(key):
            raise RuntimeError("Set both Supabase configuration values or leave both empty.")
        self.remote = None
        if url and key:
            headers = {"apikey": key}
            if not key.startswith("sb_secret_"):
                headers["Authorization"] = f"Bearer {key}"
            self.remote = httpx.AsyncClient(base_url=f"{url}/storage/v1/", headers=headers, timeout=20)

    async def check(self):
        if self.remote:
            result = await self.remote.get(f"bucket/{self.bucket}")
            result.raise_for_status()
            if result.json().get("public") is not False:
                raise RuntimeError("Choose a private Supabase bucket.")

    async def put(self, data: bytes) -> str:
        name = f"{uuid4()}.docx"
        if self.remote:
            result = await self.remote.post(f"object/{self.bucket}/{name}", content=data,
                                            headers={"Content-Type": MIME})
            result.raise_for_status()
        else:
            Path("/data", name).write_bytes(data)
        return name

    async def get(self, name: str) -> bytes:
        if self.remote:
            result = await self.remote.get(f"object/{self.bucket}/{name}")
            result.raise_for_status()
            return result.content
        try:
            return Path("/data", name).read_bytes()
        except FileNotFoundError as exc:
            raise HTTPException(404, "Document file unavailable.") from exc

    async def close(self):
        if self.remote:
            await self.remote.aclose()
