/**
 * The only part of the live RA3 home a write session may touch.
 *
 * Zones are pinned, not taken from the area: the office area also holds a
 * closet light, and the closet is off limits. Denied areas are refused even
 * if a scope bug ever reached them.
 */
export const OFFICE_SCOPE = {
  area: "/area/32",
  zones: ["/zone/518", "/zone/546", "/zone/574"],
  deny: ["/area/912", "/area/1280", "/area/13719", "/area/13735", "/area/1208"],
} as const;
