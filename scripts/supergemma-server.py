#!/usr/bin/env python3
import os
import sys

import mlx_lm.utils as utils
from mlx_lm import server


MODEL_PATH = os.environ.get(
    "SUPERGEMMA_MODEL_PATH",
    "/Users/USER/models/supergemma4-e4b-abliterated-mlx",
)
MODEL_ALIASES = tuple(
    alias.strip()
    for alias in os.environ.get(
        "SUPERGEMMA_MODEL_ALIASES",
        "supergemma4-e4b-abliterated-mlx,supergemma,gemma4",
    ).split(",")
    if alias.strip()
)

_original_load_model = utils.load_model
_original_model_provider_init = server.ModelProvider.__init__


def load_model_nonstrict(*args, **kwargs):
    kwargs["strict"] = False
    return _original_load_model(*args, **kwargs)


def model_provider_init_with_aliases(self, cli_args):
    _original_model_provider_init(self, cli_args)
    for alias in MODEL_ALIASES:
        self._model_map[alias] = cli_args.model
        self._adapter_map[alias] = cli_args.adapter_path
        self._draft_model_map[alias] = cli_args.draft_model


utils.load_model = load_model_nonstrict
server.ModelProvider.__init__ = model_provider_init_with_aliases


if __name__ == "__main__":
    host = os.environ.get("MLX_SERVER_HOST", "127.0.0.1")
    port = os.environ.get("MLX_SERVER_PORT", os.environ.get("LLAMA_SERVER_PORT", "8080"))

    print(f"Starting MLX server for SuperGemma at http://{host}:{port}")
    print(f"Model: {MODEL_PATH}")
    print(f"Aliases: {', '.join(MODEL_ALIASES)}")

    sys.argv = [
        "mlx_lm.server",
        "--model",
        MODEL_PATH,
        "--host",
        host,
        "--port",
        port,
    ]
    server.main()
