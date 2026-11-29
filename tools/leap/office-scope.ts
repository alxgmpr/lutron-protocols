/**
 * The only part of the live RA3 home a write session may touch.
 *
 * Zones are pinned, not taken from the area, so a zone newly filed under the
 * office is out of scope until someone adds it here on purpose. All four
 * current office zones are cleared, the office closet light included
 * (confirmed 2026-11-29; it is not the bedroom closet). Denied areas are
 * refused even if a scope bug ever reached them.
 */
export const OFFICE_SCOPE = {
  area: "/area/32",
  zones: ["/zone/518", "/zone/546", "/zone/574", "/zone/3663"],
  deny: ["/area/912", "/area/1280", "/area/13719", "/area/13735", "/area/1208"],
} as const;
