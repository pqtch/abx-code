"""Run the installed Claude Code binary against a synthetic, loopback-only Messages fixture."""

import json
import os
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[1] / "plugin"


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if not self.path.startswith("/v1/messages"):
            self.send_error(404)
            return
        data = json.loads(raw)
        self.server.requests.append(data)
        text = "Fixture reply."
        message = dict(
            id="msg_abx",
            type="message",
            role="assistant",
            model=data["model"],
            content=[],
            stop_reason=None,
            stop_sequence=None,
            usage={"input_tokens": 10, "output_tokens": 1},
        )
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def send(event, **values):
            value = json.dumps({"type": event, **values})
            self.wfile.write(f"event: {event}\ndata: {value}\n\n".encode())

        send("message_start", message=message)
        invoke = (
            "EXERCISE-TOOL" in raw.decode()
            and b"tool_result" not in json.dumps(data["messages"]).encode()
        )
        if invoke:
            send(
                "content_block_start",
                index=0,
                content_block={
                    "type": "tool_use",
                    "id": "toolu_123",
                    "name": "mcp__abx__recall",
                    "input": {},
                },
            )
            send(
                "content_block_delta",
                index=0,
                delta={
                    "type": "input_json_delta",
                    "partial_json": json.dumps({"query": "orbit"}),
                },
            )
        else:
            send(
                "content_block_start",
                index=0,
                content_block={"type": "text", "text": ""},
            )
            send(
                "content_block_delta",
                index=0,
                delta={"type": "text_delta", "text": text},
            )
        send("content_block_stop", index=0)
        send(
            "message_delta",
            delta={
                "stop_reason": "tool_use" if invoke else "end_turn",
                "stop_sequence": None,
            },
            usage={"output_tokens": 3},
        )
        send("message_stop")


def main():
    with (
        tempfile.TemporaryDirectory() as tmp,
        ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server,
    ):
        tmp = Path(tmp)
        work = tmp / "sample"
        work.mkdir()
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        env = dict(
            PATH=os.environ["PATH"],
            HOME=str(tmp),
            ABX_HOME=str(tmp / "state"),
            CLAUDE_CONFIG_DIR=str(tmp / "config"),
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
            DISABLE_AUTOUPDATER="1",
            ANTHROPIC_API_KEY="fixture-only",
            ANTHROPIC_BASE_URL=f"http://127.0.0.1:{server.server_port}",
        )

        def run(*args):
            res = subprocess.run(
                args,
                cwd=work,
                env=env,
                capture_output=True,
                text=True,
                timeout=45,
                stdin=subprocess.DEVNULL,
            )
            if res.returncode:
                raise RuntimeError(res.stdout[-800:] + res.stderr[-800:])
            return res.stdout

        abx = PLUGIN / "bin/abx"
        run(abx, "join", "ada", "--self", "I am Ada. CANARY-84", "--record")
        run(abx, "thread", "orion", "Build the lantern. NEXT-92")
        run(
            "claude",
            "plugin",
            "marketplace",
            "add",
            str(PLUGIN.parent),
            "--scope",
            "local",
        )
        run("claude", "plugin", "install", "abx@abx-code", "--scope", "local")
        for query in (
            "remember orbit: ALPHA-45",
            "Where is the orbit?",
            "correct orbit: BETA-96",
            "EXERCISE-TOOL",
        ):
            server.requests.clear()
            result = run(
                "claude",
                "-p",
                "--model",
                "haiku",
                "--output-format",
                "json",
                "--allowedTools",
                "mcp__abx__recall",
                "--",
                query,
            )
            assert "Fixture reply" in result, result[:300]
            body = json.dumps(server.requests)
            if query == "EXERCISE-TOOL":
                replies = [
                    block
                    for req in server.requests
                    for msg in req["messages"]
                    for block in msg["content"]
                    if isinstance(block, dict) and block.get("type") == "tool_result"
                ]
                assert "BETA-96" in json.dumps(replies), str(replies)[:400]
                assert "ALPHA-45" not in body, (
                    "Superseded decision leaked into a fresh session."
                )
            current = (
                "BETA-96" if query.startswith(("correct", "EXERCISE")) else "ALPHA-45"
            )
            for expected in ("CANARY-84", "NEXT-92", current, "mcp__abx__recall"):
                assert expected in body, (expected, len(body), len(server.requests))
        assert "Fixture reply" in run(abx, "sessions", "orbit")
        assert "ALPHA-45" in run(abx, "sessions", "orbit")
        run("claude", "plugin", "uninstall", "abx@abx-code", "--scope", "local")
        server.shutdown()
        print(
            "Marketplace install, four sessions, identity, thread, correction, recall tool and Stop capture OK"
        )


if __name__ == "__main__":
    main()
