"""Expose scoped MemOS read and write operations through MCP."""

import argparse
import os

import httpx
from fastmcp import FastMCP
from fastmcp.exceptions import ToolError
from fastmcp.server.auth import StaticTokenVerifier
from starlette.responses import JSONResponse


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scope", required=True)
    parser.add_argument("--port", required=True, type=int)
    args = parser.parse_args()
    scope = args.scope
    api_url = "http://127.0.0.1:18105/product"
    token = os.environ["MEMOS_MCP_TOKEN"]
    auth = StaticTokenVerifier(tokens={token: {"client_id": "quant-benchmark", "scopes": []}})
    mcp = FastMCP(
        "MemOS Benchmark Memory",
        instructions="Store and retrieve text memories for the current trajectory.",
        auth=auth,
    )

    async def request(operation, payload):
        try:
            async with httpx.AsyncClient(timeout=27, trust_env=False) as client:
                response = await client.post(
                    f"{api_url}/{operation}", json={"user_id": scope, **payload},
                )
                response.raise_for_status()
                result = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise ToolError(f"MemOS {operation} failed ({type(exc).__name__})") from None
        if result.get("code") != 200:
            raise ToolError(f"MemOS {operation} failed")
        return result

    @mcp.tool()
    async def add_memory(memory_content: str) -> dict:
        """Extract and store a text memory synchronously for the current trajectory."""
        result = await request("add", {
            "messages": [{"role": "user", "content": memory_content}],
            "writable_cube_ids": [scope],
            "async_mode": "sync",
            "mode": "fast",
        })
        data = result["data"]
        return {"message": result["message"], "memories": data}

    @mcp.tool()
    async def search_memories(query: str, top_k: int = 10) -> dict:
        """Search the current trajectory's textual memories with reranking."""
        result = await request("search", {
            "query": query,
            "readable_cube_ids": [scope],
            "top_k": max(1, min(top_k, 30)),
            "rerank": True,
            "include_preference": False,
            "search_tool_memory": False,
            "include_skill_memory": False,
        })
        return {"text_mem": result["data"]["text_mem"]}

    @mcp.custom_route("/health", methods=["GET"])
    async def health(_request):
        return JSONResponse({"status": "ok"})

    mcp.run(transport="http", host="127.0.0.1", port=args.port, show_banner=False)


if __name__ == "__main__":
    main()
