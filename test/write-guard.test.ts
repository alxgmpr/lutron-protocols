import assert from "node:assert/strict";
import test, { describe } from "node:test";
import type { JsonValue } from "../lib/data-values";
import {
  type Frame,
  GuardedConnection,
  planConfirm,
  refusal,
  resolveScope,
  WriteRefused,
} from "../lib/write-guard";

const scope = {
  area: "/area/10",
  hrefs: new Set(["/area/10", "/zone/1", "/zone/2", "/device/5", "/preset/7"]),
};
const deny = ["/area/99"];
const opts = { scope, deny };
const zoneCmd: Frame = {
  type: "CreateRequest",
  url: "/zone/1/commandprocessor",
  body: { Command: { CommandType: "GoToLevel" } },
};

describe("refusal", () => {
  test("allows a command to an in-scope zone", () => {
    assert.equal(refusal(zoneCmd, opts), null);
  });
  test("allows an update of an in-scope zone", () => {
    assert.equal(
      refusal({ type: "UpdateRequest", url: "/zone/2", body: {} }, opts),
      null,
    );
  });
  test("refuses a zone outside the scope", () => {
    assert.match(
      refusal({ ...zoneCmd, url: "/zone/3/commandprocessor" }, opts) ?? "",
      /outside/,
    );
  });
  test("refuses a body href outside the scope", () => {
    const f: Frame = {
      type: "CreateRequest",
      url: "/countdowntimer",
      body: { CountdownTimer: { AssociatedZone: { href: "/zone/3" } } },
    };
    assert.match(refusal(f, opts) ?? "", /\/zone\/3 is outside/);
  });
  test("refuses a denied area even if it were in scope", () => {
    const wide = {
      scope: { ...scope, hrefs: new Set([...scope.hrefs, "/area/99"]) },
      deny,
    };
    assert.match(
      refusal({ type: "UpdateRequest", url: "/area/99", body: {} }, wide) ?? "",
      /denied/,
    );
  });
  test("refuses device and area command processors", () => {
    assert.match(
      refusal({ ...zoneCmd, url: "/device/5/commandprocessor" }, opts) ?? "",
      /only zone/,
    );
    assert.match(
      refusal({ ...zoneCmd, url: "/area/10/commandprocessor" }, opts) ?? "",
      /only zone/,
    );
  });
  test("refuses scene programming unless allowed", () => {
    const f: Frame = {
      type: "CreateRequest",
      url: "/preset/7/dimmedlevelassignment",
      body: { DimmedLevelAssignment: { AffectedZone: { href: "/zone/1" } } },
    };
    assert.match(refusal(f, opts) ?? "", /scene programming/);
    assert.equal(refusal(f, { ...opts, allowScenes: true }), null);
  });
  test("scene programming still needs in-scope targets", () => {
    const f: Frame = {
      type: "CreateRequest",
      url: "/preset/7/dimmedlevelassignment",
      body: { DimmedLevelAssignment: { AffectedZone: { href: "/zone/3" } } },
    };
    assert.match(refusal(f, { ...opts, allowScenes: true }) ?? "", /outside/);
  });
  test("refuses a non-write and a URL naming nothing", () => {
    // A frame off the wire is not type-checked; the runtime check catches it.
    const read: Frame = JSON.parse('{"type":"ReadRequest","url":"/zone/1"}');
    assert.match(refusal(read, opts) ?? "", /not a write/);
    assert.match(
      refusal(
        { type: "CreateRequest", url: "/countdowntimer", body: {} },
        opts,
      ) ?? "",
      /names no resource/,
    );
  });
});

describe("GuardedConnection", () => {
  const sent: unknown[] = [];
  const conn = {
    send: async (...args: unknown[]) => {
      sent.push(args);
      return { Header: { StatusCode: "201 Created" } };
    },
  };

  test("refuses every write when built without options", async () => {
    const g = new GuardedConnection(conn, null);
    await assert.rejects(g.write(zoneCmd), WriteRefused);
  });
  test("refuses an in-scope frame that is not confirmed", async () => {
    const g = new GuardedConnection(conn, { ...opts, confirm: () => false });
    await assert.rejects(g.write(zoneCmd), /not confirmed/);
  });
  test("sends a confirmed in-scope frame, once per plan entry", async () => {
    sent.length = 0;
    const g = new GuardedConnection(conn, {
      ...opts,
      confirm: planConfirm([zoneCmd]),
    });
    await g.write(zoneCmd);
    assert.equal(sent.length, 1);
    await assert.rejects(g.write(zoneCmd), /not confirmed/);
    assert.equal(sent.length, 1);
  });
  test("a plan does not confirm a frame with a different body", async () => {
    const g = new GuardedConnection(conn, {
      ...opts,
      confirm: planConfirm([zoneCmd]),
    });
    await assert.rejects(
      g.write({ ...zoneCmd, body: { Command: { CommandType: "Raise" } } }),
      /not confirmed/,
    );
  });
});

describe("resolveScope", () => {
  const bodies = new Map<string, JsonValue>([
    ["/area/10", { Area: { href: "/area/10", IsLeaf: true } }],
    [
      "/area/10/associatedzone",
      {
        Zones: [{ href: "/zone/1" }, { href: "/zone/2" }],
      },
    ],
    [
      "/area/10/associatedcontrolstation",
      {
        ControlStations: [
          {
            href: "/controlstation/4",
            AssociatedArea: { href: "/area/10" },
            AssociatedGangedDevices: [{ Device: { href: "/device/5" } }],
          },
        ],
      },
    ],
    [
      "/area/10/areascene",
      {
        AreaScenes: [{ href: "/areascene/8", Preset: { href: "/preset/8" } }],
      },
    ],
    // A keypad button programmed against a zone in another area.
    [
      "/device/5/buttongroup/expanded",
      {
        ButtonGroupsExpanded: [
          {
            href: "/buttongroup/6",
            AffectedZones: [{ href: "/zone/77" }],
            Buttons: [
              {
                href: "/button/9",
                ProgrammingModel: {
                  href: "/programmingmodel/11",
                  Preset: { href: "/preset/12" },
                },
              },
            ],
          },
        ],
      },
    ],
  ]);

  const conn = {
    send: async (_t: string, url: string) =>
      bodies.has(url)
        ? { Header: { StatusCode: "200 OK" }, Body: bodies.get(url) }
        : { Header: { StatusCode: "404 NotFound" } },
  };

  test("collects the area's own resources", async () => {
    const s = await resolveScope(conn, "/area/10", deny);
    for (const h of [
      "/area/10",
      "/zone/1",
      "/zone/2",
      "/controlstation/4",
      "/device/5",
      "/areascene/8",
      "/preset/8",
      "/buttongroup/6",
      "/button/9",
      "/programmingmodel/11",
      "/preset/12",
    ]) {
      assert.ok(s.hrefs.has(h), h);
    }
  });
  test("never takes a zone from a keypad's programming", async () => {
    const s = await resolveScope(conn, "/area/10", deny);
    assert.ok(!s.hrefs.has("/zone/77"));
  });
  test("a zone pin keeps only the pinned zones", async () => {
    const s = await resolveScope(conn, "/area/10", deny, ["/zone/1"]);
    assert.ok(s.hrefs.has("/zone/1"));
    assert.ok(!s.hrefs.has("/zone/2"));
  });
  test("a zone pin naming a zone outside the area throws", async () => {
    await assert.rejects(
      resolveScope(conn, "/area/10", deny, ["/zone/77"]),
      /not in \/area\/10/,
    );
  });
  test("refuses a denied area and a parent area", async () => {
    await assert.rejects(resolveScope(conn, "/area/99", deny), /denied/);
    bodies.set("/area/20", { Area: { href: "/area/20", IsLeaf: false } });
    await assert.rejects(resolveScope(conn, "/area/20", deny), /not a leaf/);
  });
});
