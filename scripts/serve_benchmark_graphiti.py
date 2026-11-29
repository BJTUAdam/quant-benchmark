"""Serve Graphiti write and search tools scoped to one benchmark trajectory."""

import argparse
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--memory-root", required=True, type=Path)
    parser.add_argument("--group-id", required=True)
    parser.add_argument("--port", required=True, type=int)
    args = parser.parse_args()
    sys.path.insert(0, str(args.memory_root))

    # This integration loads the installed Graphiti server and DashScope adapter.
    from start_graphiti import CrossEncoderFactory, DashScopeCrossEncoder
    import graphiti_mcp_server as graphiti
    from graphiti_core.search.search_config_recipes import EDGE_HYBRID_SEARCH_CROSS_ENCODER
    from mcp.server.mcpserver import MCPServer
    from starlette.responses import JSONResponse

    group = args.group_id
    scoped = MCPServer(
        "Graphiti Benchmark Memory",
        instructions="This memory stores episodes and retrieves facts for the current trajectory. "
        "Graphiti processes writes asynchronously, so recent episodes may take time to become searchable.",
    )

    @scoped.tool()
    async def add_memory(
        name: str,
        episode_body: str,
        source: str = "text",
        source_description: str = "",
        reference_time: str | None = None,
    ) -> graphiti.SuccessResponse | graphiti.ErrorResponse:
        """Queue an episode for Graphiti to extract and store its facts in the current trajectory."""
        return await graphiti.add_memory(
            name=name, episode_body=episode_body, group_id=group, source=source,
            source_description=source_description, reference_time=reference_time,
        )

    @scoped.tool()
    async def search_memory_facts(query: str, max_facts: int = 10) -> graphiti.FactSearchResponse:
        """Search facts in the current trajectory with Graphiti hybrid search and cross-encoder reranking."""
        recipe = EDGE_HYBRID_SEARCH_CROSS_ENCODER.model_copy(deep=True)
        recipe.limit = max(1, min(max_facts, 30))
        client = await graphiti.graphiti_service.get_client()
        results = await client.search_(query=query, config=recipe, group_ids=[group])
        facts = [graphiti.format_fact_result(edge) for edge in results.edges]
        return graphiti.FactSearchResponse(
            message="Facts retrieved successfully" if facts else "No relevant facts found",
            facts=facts,
        )

    scoped.add_tool(graphiti.get_status)
    scoped.custom_route("/health", methods=["GET"])(graphiti.health_check)

    @scoped.custom_route("/drain", methods=["POST"])
    async def drain(_request) -> JSONResponse:
        # QueueService has no public method to await both queued and active writes.
        queue = graphiti.queue_service._episode_queues.get(group)
        if queue is not None:
            await queue.join()
        return JSONResponse({"status": "idle"})

    CrossEncoderFactory.create = staticmethod(lambda *_: DashScopeCrossEncoder())
    graphiti.mcp = scoped
    sys.argv[1:] = [
        "--config", str(args.memory_root / "graphiti.compare.yml"),
        "--group-id", group, "--port", str(args.port),
    ]
    graphiti.main()


if __name__ == "__main__":
    main()
