import { and, eq, lt, notExists, notLike } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "@/db/schema";
import { accessOf, appAt, mayBeApp, publishedApp, type Access } from "./apps";

const {
  aiAppSpace,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} = schema;
export type Database = DrizzleD1Database<typeof schema>;
export type Connection = {
  app: string;
  name: string;
  access: Access;
  since: string;
  /** The workspace chosen for its new quizzes, if any. */
  space: string | null;
};

const listOf = (json: string): string[] => {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.map(String) : [];
};

/**
 * What a teacher lets an app do right now. Asked for on every request: the app's
 * own pass lasts an hour and can't be taken back, so this is what makes
 * Disconnect work at once.
 */
export async function allowedNow(
  db: Database,
  userId: string,
  clientId: string,
): Promise<string[]> {
  if (!mayBeApp(clientId)) return [];
  const row = await db
    .select({ scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .where(
      and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)),
    )
    .get();
  return row ? listOf(row.scopes) : [];
}

/** Long enough to connect again after disconnecting. */
const UNUSED_APP_MS = 7 * 24 * 60 * 60 * 1000;

/** Expired passes, and apps that signed themselves up but nobody let in. */
export const forgetUnused = (db: Database, now = new Date()) =>
  db.batch([
    db.delete(oauthRefreshToken).where(lt(oauthRefreshToken.expiresAt, now)),
    db
      .delete(oauthClient)
      .where(
        and(
          notLike(oauthClient.clientId, "https://%"),
          lt(oauthClient.createdAt, new Date(now.getTime() - UNUSED_APP_MS)),
          notExists(
            db
              .select({ id: oauthConsent.id })
              .from(oauthConsent)
              .where(eq(oauthConsent.clientId, oauthClient.clientId)),
          ),
        ),
      ),
  ]);

/**
 * Known by where its answers go. One on someone's computer has only the name it
 * gave itself, which is enough to tell several apart.
 */
function nameOf(clientId: string, ownName: string | null, addresses: string[]) {
  const known =
    publishedApp(clientId) ??
    addresses
      .map(appAt)
      .find((app) => app && app !== appAt("http://localhost/"));
  return known?.name ?? `${ownName || "An app"} (on a computer)`;
}

export async function connectionsOf(
  db: Database,
  userId: string,
): Promise<Connection[]> {
  const rows = await db
    .select({
      clientId: oauthConsent.clientId,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      ownName: oauthClient.name,
      addresses: oauthClient.redirectUris,
      space: aiAppSpace.organizationId,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .leftJoin(
      aiAppSpace,
      and(
        eq(aiAppSpace.clientId, oauthConsent.clientId),
        eq(aiAppSpace.userId, oauthConsent.userId),
      ),
    )
    .where(eq(oauthConsent.userId, userId));
  return rows.flatMap(
    ({ clientId, scopes, createdAt, ownName, addresses, space }) => {
      const access = accessOf(listOf(scopes));
      return mayBeApp(clientId) && access
        ? [
            {
              app: clientId,
              name: nameOf(clientId, ownName, listOf(addresses)),
              access,
              since: createdAt.toISOString(),
              space,
            },
          ]
        : [];
    },
  );
}

/** Takes back what was allowed, and what would let the app ask for a new pass. */
export const disconnect = (db: Database, userId: string, clientId: string) => {
  const remove = (
    table:
      | typeof aiAppSpace
      | typeof oauthConsent
      | typeof oauthAccessToken
      | typeof oauthRefreshToken,
  ) =>
    db
      .delete(table)
      .where(and(eq(table.userId, userId), eq(table.clientId, clientId)));
  return db.batch([
    remove(oauthConsent),
    remove(oauthAccessToken),
    remove(oauthRefreshToken),
    remove(aiAppSpace),
  ]);
};
