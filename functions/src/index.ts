/**
 * Reference Firebase Cloud Functions (Gen 2) for DCPL 2.0
 * Deploy via `firebase deploy --only functions` on a Blaze Firebase project
 * to enable server-side Firestore triggers for standings recalculation & FCM broadcasts.
 *
 * Note: The DCPL 2.0 web application also runs identical idempotent standings recalculation
 * and VAPID Web Push broadcasting via server.ts so all features work immediately on Starter Tier.
 */

export interface CloudFunctionMatchDoc {
  id: string;
  seasonId: string;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled';
  stage: string;
  teamAId: string;
  teamBId: string;
  winnerTeamId?: string;
  resultSummary?: string;
}

export function buildMatchNotificationPayload(match: CloudFunctionMatchDoc) {
  return {
    notification: {
      title: `DCPL Match Update (${match.status.toUpperCase()})`,
      body: match.resultSummary || 'Open DCPL for the latest scorecard and standings.',
    },
    data: {
      matchId: match.id,
      seasonId: match.seasonId,
      targetPath: `/?view=matches&match=${match.id}`,
      dedupeKey: `fcm-${match.id}-${match.status}`,
    },
  };
}
