import assert from "node:assert/strict";
import test, { describe } from "node:test";
import type { JsonValue } from "../lib/data-values";
import { refusal } from "../lib/write-guard";
import {
  approvedFrames,
  buildPlan,
  drift,
  nudge,
  planHash,
  planReads,
  zoneLevel,
} from "../lib/write-plan";

const scope = {
  area: "/area/10",
  hrefs: new Set([
    "/area/10",
    "/zone/1",
    "/zone/2",
    "/controlstation/4",
    "/device/5",
    "/button/9",
    "/button/3",
    "/preset/7",
    "/programmingmodel/11",
  ]),
};
const zones = ["/zone/1", "/zone/2"];
const status = (level: number): JsonValue => ({
  ZoneStatus: { href: "/zone/1/status", Level: level, StatusAccuracy: "Good" },
});
const reads = new Map<string, JsonValue>([
  ["/area/10", { Area: { href: "/area/10", Name: "<name>" } }],
  ["/zone/1", { Zone: { href: "/zone/1" } }],
  ["/controlstation/4", { ControlStation: { href: "/controlstation/4" } }],
  ["/button/3", { Button: { href: "/button/3" } }],
  ["/zone/1/status", status(80)],
  ["/zone/2/status", status(0)],
]);

describe("nudge", () => {
  test("moves 20 toward the middle and stays in 0-100", () => {
    assert.equal(nudge(100), 80);
    assert.equal(nudge(50), 30);
    assert.equal(nudge(49), 69);
    assert.equal(nudge(0), 20);
  });
});

describe("buildPlan", () => {
  const plan = buildPlan(scope, zones, reads);

  test("reads only what the plan needs", () => {
    assert.deepEqual(planReads(scope, zones).sort(), [...reads.keys()].sort());
  });
  test("echoes one of each safe type, never a device or scene resource", () => {
    const echoed = plan.steps
      .filter((s) => s.kind === "echo")
      .map((s) => s.target);
    assert.deepEqual(echoed, [
      "/area/10",
      "/zone/1",
      "/controlstation/4",
      "/button/3",
    ]);
  });
  test("an echo's restore is the state read at plan time", () => {
    for (const s of plan.steps.filter((s) => s.kind === "echo")) {
      assert.deepEqual(s.frames[0]?.body, reads.get(s.target));
      assert.deepEqual(s.restore, s.frames);
    }
  });
  test("a level step moves and restores to the planned level", () => {
    const step = plan.steps.find((s) => s.target === "/zone/2");
    assert.equal(zoneLevel(step?.frames[0]?.body ?? null), undefined);
    assert.deepEqual(step?.frames[0]?.body, {
      Command: {
        CommandType: "GoToDimmedLevel",
        DimmedLevelParameters: { Level: 20, FadeTime: "00:00:01" },
      },
    });
    assert.deepEqual(step?.restore[0]?.body, {
      Command: {
        CommandType: "GoToDimmedLevel",
        DimmedLevelParameters: { Level: 0, FadeTime: "00:00:01" },
      },
    });
  });
  test("records pre for every step's read", () => {
    assert.deepEqual(
      plan.pre.map(([u]) => u).sort(),
      plan.steps.map((s) => s.readUrl).sort(),
    );
  });
  test("every approved frame passes the guard", () => {
    for (const f of approvedFrames(plan)) {
      assert.equal(refusal(f, { scope, deny: [] }), null, f.url);
    }
  });
  test("skips a step whose body names something outside the scope", () => {
    const withParent = new Map(reads);
    withParent.set("/controlstation/4", {
      ControlStation: {
        href: "/controlstation/4",
        Parent: { href: "/area/3" },
      },
    });
    const p = buildPlan(scope, zones, withParent);
    assert.ok(!p.steps.some((s) => s.target === "/controlstation/4"));
    assert.match(p.skipped[0]?.reason ?? "", /\/area\/3 is outside/);
    assert.ok(!p.pre.some(([u]) => u === "/controlstation/4"));
  });
  test("a missing read is an error, not a guess", () => {
    const partial = new Map(reads);
    partial.delete("/zone/2/status");
    assert.throws(() => buildPlan(scope, zones, partial), /no read/);
  });
});

describe("planHash", () => {
  test("any byte change changes the approval token", () => {
    const text = JSON.stringify(buildPlan(scope, zones, reads));
    assert.notEqual(planHash(text), planHash(text.replace("80", "81")));
    assert.equal(planHash(text), planHash(String(text)));
  });
});

describe("drift", () => {
  test("zone status compares Level only", () => {
    const moved: JsonValue = {
      ZoneStatus: { href: "/zone/1/status", Level: 80, StatusAccuracy: "Bad" },
    };
    assert.equal(drift("/zone/1/status", status(80), moved), null);
    assert.match(
      drift("/zone/1/status", status(80), status(60)) ?? "",
      /80 -> 60/,
    );
  });
  test("anything else compares whole", () => {
    const a: JsonValue = { Button: { href: "/button/3", Name: "x" } };
    const b: JsonValue = { Button: { href: "/button/3", Name: "y" } };
    assert.equal(drift("/button/3", a, a), null);
    assert.ok(drift("/button/3", a, b));
  });
});

describe("golevel-led set", () => {
  const ledScope = {
    area: scope.area,
    hrefs: new Set([...scope.hrefs, "/led/8", "/led/6"]),
  };
  const ledReads = new Map<string, JsonValue>([
    ...reads,
    ["/led/6/status", { LEDStatus: { href: "/led/6/status", State: "On" } }],
    ["/led/8/status", { LEDStatus: { href: "/led/8/status", State: "Off" } }],
  ]);
  const plan = buildPlan(ledScope, zones, ledReads, [], "golevel-led");

  test("reads zone and LED status only, no echo targets", () => {
    assert.deepEqual(planReads(ledScope, zones, "golevel-led"), [
      "/zone/1/status",
      "/zone/2/status",
      "/led/6/status",
      "/led/8/status",
    ]);
    assert.ok(!plan.steps.some((s) => s.kind === "echo"));
    assert.equal(plan.set, "golevel-led");
  });
  test("moves with GoToLevel and restores with GoToDimmedLevel", () => {
    const step = plan.steps.find((s) => s.target === "/zone/1");
    assert.equal(step?.kind, "zone-golevel");
    assert.deepEqual(step?.frames[0]?.body, {
      Command: {
        CommandType: "GoToLevel",
        Parameter: [{ Type: "Level", Value: 60 }],
      },
    });
    assert.deepEqual(step?.restore[0]?.body, {
      Command: {
        CommandType: "GoToDimmedLevel",
        DimmedLevelParameters: { Level: 80, FadeTime: "00:00:01" },
      },
    });
  });
  test("flips each LED and restores its read state", () => {
    const steps = plan.steps.filter((s) => s.kind === "led-state");
    assert.deepEqual(
      steps.map((s) => [
        s.frames[0]?.url,
        s.frames[0]?.body,
        s.restore[0]?.body,
      ]),
      [
        [
          "/led/6/status",
          { LEDStatus: { State: "Off" } },
          { LEDStatus: { State: "On" } },
        ],
        [
          "/led/8/status",
          { LEDStatus: { State: "On" } },
          { LEDStatus: { State: "Off" } },
        ],
      ],
    );
  });
  test("every frame passes the guard", () => {
    for (const f of approvedFrames(plan)) {
      assert.equal(refusal(f, { scope: ledScope, deny: [] }), null, f.url);
    }
  });
  test("an LED without an On/Off State is an error", () => {
    const bad = new Map(ledReads);
    bad.set("/led/6/status", { LEDStatus: { href: "/led/6/status" } });
    assert.throws(
      () => buildPlan(ledScope, zones, bad, [], "golevel-led"),
      /On\/Off/,
    );
  });
});

describe("drift on LED status", () => {
  const on: JsonValue = { LEDStatus: { href: "/led/6/status", State: "On" } };
  const off: JsonValue = { LEDStatus: { href: "/led/6/status", State: "Off" } };
  test("compares State, not Level", () => {
    assert.equal(drift("/led/6/status", on, on), null);
    assert.match(drift("/led/6/status", on, off) ?? "", /On -> Off/);
  });
  test("a body with no State never passes as unchanged", () => {
    assert.ok(drift("/led/6/status", { LEDStatus: {} }, { LEDStatus: {} }));
  });
});
