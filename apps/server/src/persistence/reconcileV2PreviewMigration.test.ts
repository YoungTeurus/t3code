import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";

import { migrationManifest, runMigrations } from "./Migrations.ts";
import PullRequestFilesViewed from "./Migrations/053_PullRequestFilesViewed.ts";
import RemoveRedundantProjectionIndexes from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import ThreadSnoozeDependencies from "./ForkMigrations/F001_ThreadSnoozeDependencies.ts";
import RemoteApprovalAttention from "./ForkMigrations/F002_RemoteApprovalAttention.ts";
import OrchestrationV2 from "./Migrations/055_OrchestrationV2.ts";

const seedPreview = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* runMigrations({ toMigrationInclusive: 52 });
  yield* Migrator.make({})({
    loader: Migrator.fromRecord({ "53_OrchestrationV2": OrchestrationV2 }),
  });
  yield* sql`
    INSERT INTO orchestration_v2_legacy_imports
      (thread_id, source_updated_at, shell_imported_at, transcript_imported_at, imported_message_count)
    VALUES ('preview-thread', '2026-09-15', '2026-09-15', '2026-09-16', 42)
  `;
  yield* sql`
    UPDATE effect_sql_migrations SET created_at = '2026-09-15 00:00:00' WHERE migration_id = 53
  `;
});

describe("V2 preview upgrade", () => {
  it.effect("upgrades a published preview without replaying V2 or losing import progress", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      const imports = yield* sql`SELECT * FROM orchestration_v2_legacy_imports`;
      assert.deepStrictEqual(yield* runMigrations(), [
        [53, "PullRequestFilesViewed"],
        [54, "ProjectionThreadsAutoSettleDisabledAt"],
        [56, "RemoveRedundantProjectionIndexes"],
        [57, "ScheduledTaskWebhooks"],
        [58, "WebhookRelayDeliveries"],
        [59, "McpAppModelContext"],
        [60, "ThreadSnapshotWindowIndexes"],
        [61, "PullRequestReviewGuides"],
        [62, "ThreadFailureLookupIndex"],
        [63, "DropUnusedV1Projections"],
        [64, "CanonicalizeThreadPullRequestLinks"],
        [65, "CodexUsageNativeTurnIndex"],
        [66, "RepairClientSettlementTimestamps"],
        [67, "WebhookDedupe"],
        [68, "ShellStopRequestIndex"],
        [69, "ThreadMessageSearch"],
        [70, "PeerLinks"],
        [71, "PeerLinkFence"],
        [72, "WaitingLinkRequestIndex"],
        [73, "ActiveTurnItemIndexes"],
        [74, "ExcludeAttachmentPlaceholdersFromSearch"],
        [75, "SubagentDeliveryState"],
        [76, "ProjectionProjectsPinArchive"],
        [77, "RepairBooleanSettledOverride"],
        [78, "DropOrchestrationEventCorrelationIndex"],
        [79, "DelegatedRecoveryIndexes"],
        [80, "ScheduledTaskThreadMode"],
        [81, "ProjectionMessageSearchText"],
        [82, "TurnItemConversationIndex"],
        [83, "CommandReadIndexes"],
        [84, "LastExecutedRunIndex"],
        [85, "TurnItemCounts"],
        [86, "QueuedTurnInputIndex"],
        [87, "ProjectionProjectsCustomTitle"],
        [88, "TurnItemTypeStatusIndex"],
        [89, "ShellThreadReadIndexes"],
        [90, "AuthConnectDevices"],
        [91, "AuthConnectDeniedRequests"],
        [92, "QueuedTurnInputIndexJsonValid"],
        [93, "ProviderTurnAttemptIndex"],
        [94, "TurnItemMessageOrdinalIndex"],
        [95, "TurnItemInlineWorkOutput"],
        [96, "RepairStaleTitleRegeneration"],
        [97, "IssueTrackerBindings"],
        [98, "ActiveShellIndexIndexes"],
        [99, "BackgroundRecoveryIndexes"],
        [100, "TurnStartReadIndexes"],
        [101, "DelegatedTaskReadIndexes"],
        [102, "ThreadItemCounts"],
        [103, "IssueTrackerAdditionalScopes"],
        [104, "ProjectionProjectsTrackedFolders"],
        [105, "TaskFolders"],
        [106, "WorktreePathKeyIndex"],
        [107, "DeferredSlashCommandIndex"],
        [108, "AgentFeedback"],
        [109, "IssueTrackerAccounts"],
        [110, "Workflows"],
        [111, "SupersededRunAttemptIndex"],
        [112, "LayoutCommandApprovals"],
        [113, "WorkflowSkippedRuns"],
        [114, "WorkflowRunIndexes"],
        [115, "WorkflowRunTags"],
        [116, "ForkHistoryMembership"],
        [117, "WorkflowMailSender"],
        [118, "WorkflowPools"],
        [119, "WorkflowRunSubject"],
      ]);
      assert.deepStrictEqual(yield* runMigrations(), []);
      assert.deepStrictEqual(yield* sql`SELECT * FROM orchestration_v2_legacy_imports`, imports);
      const history = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
      `;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      assert.deepStrictEqual(
        yield* sql`SELECT created_at FROM effect_sql_migrations WHERE migration_id = 55`,
        [{ created_at: "2026-09-15 00:00:00" }],
      );
      yield* sql`
        INSERT INTO pull_request_files_viewed
          (provider, host, repository, number, viewer, path, revision, viewed_at)
        VALUES ('github', 'github.com', 'owner/repo', 1, 'viewer', 'file.ts', 'revision', '2026-09-17')
      `;
      assert.strictEqual((yield* sql`SELECT * FROM pull_request_files_viewed`).length, 1);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect.each([false, true])(
    "upgrades preview migration 54 with index cleanup %s",
    (withIndexes) =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 52 });
        yield* Migrator.make({})({
          loader: Migrator.fromRecord({
            "53_PullRequestFilesViewed": PullRequestFilesViewed,
            "54_OrchestrationV2": OrchestrationV2,
            ...(withIndexes
              ? { "55_RemoveRedundantProjectionIndexes": RemoveRedundantProjectionIndexes }
              : {}),
          }),
        });
        yield* runMigrations();
        assert.deepStrictEqual(yield* runMigrations(), []);
        const history = yield* sql<{
          readonly migration_id: number;
          readonly name: string;
        }>`SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id`;
        assert.deepStrictEqual(
          history.map((row) => [row.migration_id, row.name] as const),
          migrationManifest,
        );
        const columns = yield* sql<{
          readonly name: string;
        }>`PRAGMA table_info(projection_threads)`;
        assert.ok(columns.some((column) => column.name === "auto_settle_disabled_at"));
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("rolls back schema and ledger together on failure and can retry", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      yield* sql`
        CREATE TRIGGER fail_preview_upgrade BEFORE INSERT ON effect_sql_migrations
        WHEN NEW.name = 'PullRequestFilesViewed'
        BEGIN SELECT RAISE(ABORT, 'injected failure'); END
      `;
      assert.ok(Exit.isFailure(yield* Effect.exit(runMigrations())));
      assert.deepStrictEqual(
        yield* sql`SELECT migration_id, name FROM effect_sql_migrations WHERE migration_id >= 53`,
        [{ migration_id: 53, name: "OrchestrationV2" }],
      );
      assert.deepStrictEqual(
        yield* sql`SELECT name FROM sqlite_master WHERE name = 'pull_request_files_viewed'`,
        [],
      );
      assert.strictEqual((yield* sql`SELECT * FROM orchestration_v2_legacy_imports`).length, 1);
      yield* sql`DROP TRIGGER fail_preview_upgrade`;
      assert.deepStrictEqual(yield* runMigrations(), [
        [53, "PullRequestFilesViewed"],
        [54, "ProjectionThreadsAutoSettleDisabledAt"],
        [56, "RemoveRedundantProjectionIndexes"],
        [57, "ScheduledTaskWebhooks"],
        [58, "WebhookRelayDeliveries"],
        [59, "McpAppModelContext"],
        [60, "ThreadSnapshotWindowIndexes"],
        [61, "PullRequestReviewGuides"],
        [62, "ThreadFailureLookupIndex"],
        [63, "DropUnusedV1Projections"],
        [64, "CanonicalizeThreadPullRequestLinks"],
        [65, "CodexUsageNativeTurnIndex"],
        [66, "RepairClientSettlementTimestamps"],
        [67, "WebhookDedupe"],
        [68, "ShellStopRequestIndex"],
        [69, "ThreadMessageSearch"],
        [70, "PeerLinks"],
        [71, "PeerLinkFence"],
        [72, "WaitingLinkRequestIndex"],
        [73, "ActiveTurnItemIndexes"],
        [74, "ExcludeAttachmentPlaceholdersFromSearch"],
        [75, "SubagentDeliveryState"],
        [76, "ProjectionProjectsPinArchive"],
        [77, "RepairBooleanSettledOverride"],
        [78, "DropOrchestrationEventCorrelationIndex"],
        [79, "DelegatedRecoveryIndexes"],
        [80, "ScheduledTaskThreadMode"],
        [81, "ProjectionMessageSearchText"],
        [82, "TurnItemConversationIndex"],
        [83, "CommandReadIndexes"],
        [84, "LastExecutedRunIndex"],
        [85, "TurnItemCounts"],
        [86, "QueuedTurnInputIndex"],
        [87, "ProjectionProjectsCustomTitle"],
        [88, "TurnItemTypeStatusIndex"],
        [89, "ShellThreadReadIndexes"],
        [90, "AuthConnectDevices"],
        [91, "AuthConnectDeniedRequests"],
        [92, "QueuedTurnInputIndexJsonValid"],
        [93, "ProviderTurnAttemptIndex"],
        [94, "TurnItemMessageOrdinalIndex"],
        [95, "TurnItemInlineWorkOutput"],
        [96, "RepairStaleTitleRegeneration"],
        [97, "IssueTrackerBindings"],
        [98, "ActiveShellIndexIndexes"],
        [99, "BackgroundRecoveryIndexes"],
        [100, "TurnStartReadIndexes"],
        [101, "DelegatedTaskReadIndexes"],
        [102, "ThreadItemCounts"],
        [103, "IssueTrackerAdditionalScopes"],
        [104, "ProjectionProjectsTrackedFolders"],
        [105, "TaskFolders"],
        [106, "WorktreePathKeyIndex"],
        [107, "DeferredSlashCommandIndex"],
        [108, "AgentFeedback"],
        [109, "IssueTrackerAccounts"],
        [110, "Workflows"],
        [111, "SupersededRunAttemptIndex"],
        [112, "LayoutCommandApprovals"],
        [113, "WorkflowSkippedRuns"],
        [114, "WorkflowRunIndexes"],
        [115, "WorkflowRunTags"],
        [116, "ForkHistoryMembership"],
        [117, "WorkflowMailSender"],
        [118, "WorkflowPools"],
        [119, "WorkflowRunSubject"],
      ]);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("refuses unexpected later migrations without modifying their history", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (54, 'UnknownFork')`;
      const history = yield* sql`SELECT * FROM effect_sql_migrations ORDER BY migration_id`;
      assert.ok(Exit.isFailure(yield* Effect.exit(runMigrations())));
      assert.deepStrictEqual(
        yield* sql`SELECT * FROM effect_sql_migrations ORDER BY migration_id`,
        history,
      );
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
});

it.effect.each([74, 81] as const)(
  "upgrades the fork's colliding migration ids at %s without losing snooze or approval state",
  (firstId) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: firstId - 1 });
      yield* Migrator.make({})({
        loader: Migrator.fromRecord({
          [`${firstId}_ThreadSnoozeDependencies`]: ThreadSnoozeDependencies,
          [`${firstId + 1}_RemoteApprovalAttention`]: RemoteApprovalAttention,
        }),
      });
      yield* sql`UPDATE thread_snooze_transition_cursor SET sequence = 42 WHERE id = 1`;
      yield* sql`INSERT INTO thread_approval_attention(thread_id, last_attention_sequence) VALUES ('waiting-thread', 17)`;
      yield* runMigrations();
      assert.deepStrictEqual(yield* runMigrations(), []);
      assert.deepStrictEqual(
        yield* sql`SELECT sequence FROM thread_snooze_transition_cursor WHERE id = 1`,
        [{ sequence: 42 }],
      );
      assert.deepStrictEqual(
        yield* sql`SELECT last_attention_sequence FROM thread_approval_attention WHERE thread_id = 'waiting-thread'`,
        [{ last_attention_sequence: 17 }],
      );
      const history = yield* sql<{ readonly migration_id: number; readonly name: string }>`
      SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
    `;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      assert.deepStrictEqual(
        yield* sql`SELECT migration_id, name FROM fork_sql_migrations ORDER BY migration_id`,
        [
          { migration_id: 1, name: "ThreadSnoozeDependencies" },
          { migration_id: 2, name: "RemoteApprovalAttention" },
        ],
      );
      const columns = yield* sql<{
        readonly name: string;
      }>`PRAGMA table_info(orchestration_v2_projection_subagents)`;
      assert.isTrue(columns.some((column) => column.name === "completion_delivery_state"));
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
