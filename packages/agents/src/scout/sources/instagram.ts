import { SourceItem } from "@studio/core";
import type { InstagramDiscovery, ResearchSource } from "../types";

// https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery/
// Only the publisher resolves media fields and holds the account token.
/** Map tracked posts through the publisher’s discovery function without accessing tokens. */
export function instagram(discover?: InstagramDiscovery): ResearchSource {
  return {
    kind: "instagram",
    isConfigured: (b) => !!discover && b.profile.sources.instagramAccounts.length > 0,
    async poll(b) {
      if (!discover) return [];
      const posts = await Promise.all(
        b.profile.sources.instagramAccounts.map(async (username) =>
          (await discover(username)).map((item) =>
            SourceItem.parse({
              ...item,
              source: "instagram",
              author: item.author ?? username,
              authorId: item.authorId ?? username,
            }),
          ),
        ),
      );
      return posts.flat();
    },
  };
}
