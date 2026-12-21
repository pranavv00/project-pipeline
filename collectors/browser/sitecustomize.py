"""Guard Playwright networking in the standalone LinkedIn CLI process."""
import asyncio
import os
import sys
import json
import threading
import time
import random
import resource
from urllib.parse import urlsplit

# https://playwright.dev/python/docs/network#handle-requests
try:
    from playwright.async_api import Browser

    resource.setrlimit(resource.RLIMIT_CPU, (90, 90))
    resource.setrlimit(resource.RLIMIT_FSIZE, (128 << 20,) * 2)
    if "--session" in sys.argv:
        with open(sys.argv[sys.argv.index("--session") + 1]) as stream:
            state = json.load(stream)
        cookies = state["cookies"]
        if (not any(c["name"] == "li_at" for c in cookies)
                or any(c["domain"].lstrip(".") not in {"linkedin.com", "www.linkedin.com"} for c in cookies)
                or any(s["origin"] != "https://www.linkedin.com" for s in state.get("origins", []))):
            os._exit(3)

    def check_memory():
        while True:
            if resource.getrusage(resource.RUSAGE_SELF).ru_maxrss > 1 << 30:
                os._exit(6)
            time.sleep(0.25)

    threading.Thread(target=check_memory, daemon=True).start()
    original = Browser.new_context

    async def restricted(self, **options):
        options["service_workers"] = "block"
        context = await original(self, **options)
        lock = asyncio.Lock()
        remaining = 45

        async def handle(route):
            nonlocal remaining
            request = route.request
            parts = urlsplit(request.url)
            host = parts.hostname or ""
            if (parts.scheme != "https" or not host.endswith((".linkedin.com", ".licdn.com"))
                    or request.resource_type in {"image", "media", "font", "stylesheet"}):
                return await route.abort()
            if any(s in parts.path for s in ("/challenge", "/checkpoint", "/login", "/authwall")):
                os._exit(3)
            async with lock:
                remaining -= 1
                if remaining < 0:
                    os._exit(4)
                await asyncio.sleep(random.uniform(0.4, 0.8) if host.endswith(".licdn.com")
                                    else random.uniform(3, 6))
                await route.continue_()

        def check(response):
            if response.status in (401, 403, 429, 999):
                os._exit(4)

        await context.route("**/*", handle)
        context.on("response", check)
        return context

    Browser.new_context = restricted
except BaseException:
    os._exit(6)
