import { LawPrincipalId } from "@beep/law-practice-domain/values/MatterScope";
import { MatterAuthorityConfig, MatterWallLive } from "@beep/law-practice-server/MatterAuthority";
import { GrantedScopes, LawPrincipal, MatterAccess, MatterAuthority } from "@beep/law-practice-use-cases/MatterWall";
import * as LawPractice from "@beep/shared-domain/identity/LawPractice";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";

export const fixturePrincipal = LawPrincipalId.make(7);

const grantedEverywhere = MatterAccess.cases.Granted.make({ matter: LawPractice.MatterId.make(1) });

const matterAuthorityGrantingEveryScope = MatterAuthority.of({
  authorize: Effect.fn("MatterWallFixture.authorize")(function* () {
    return grantedEverywhere;
  }),
  authorizeFamily: Effect.fn("MatterWallFixture.authorizeFamily")(function* () {
    return grantedEverywhere;
  }),
  grantedScopes: Effect.fn("MatterWallFixture.grantedScopes")(function* () {
    return GrantedScopes.make({
      scopeRefs: HashSet.empty(),
      familyKeys: HashSet.empty(),
      mailFolders: HashSet.empty(),
    });
  }),
});

export const serviceOf =
  <I, S>(key: Context.Key<I, S>) =>
  <E, R>(layer: Layer.Layer<I, E, R>) =>
    Effect.map(Layer.build(layer), (context) => Context.get(context, key));

const encodeConfigJson = S.encodeEffect(S.fromJsonString(MatterAuthorityConfig));

const configuredMatterAuthority = Effect.fn("MatterWallFixture.configuredMatterAuthority")(function* (
  config: MatterAuthorityConfig
) {
  const env = {
    BEEP_LAW_PRACTICE_PRINCIPAL: `${fixturePrincipal}`,
    BEEP_LAW_PRACTICE_MATTER_AUTHORITY: yield* encodeConfigJson(config),
  };
  const wall = MatterWallLive.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))));
  return yield* serviceOf(MatterAuthority)(wall);
});

export const provideMatterAuthority = (config: MatterAuthorityConfig) =>
  Effect.provideServiceEffect(MatterAuthority, configuredMatterAuthority(config));

export const matterWallGrantingLayer = (granted: GrantedScopes) =>
  Layer.mergeAll(
    Layer.succeed(
      MatterAuthority,
      MatterAuthority.of({
        ...matterAuthorityGrantingEveryScope,
        grantedScopes: Effect.fn("MatterWallFixture.grantedScopesOf")(function* () {
          return granted;
        }),
      })
    ),
    Layer.succeed(LawPrincipal, { principal: fixturePrincipal })
  );
