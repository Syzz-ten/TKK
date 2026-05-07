import { NextResponse } from 'next/server'

import { buildRuntimeMilestones } from '@/lib/runtime/run-status-summary'
import {
  getCrawlSessionById,
  getSourcingTaskById,
  listCrawlSessionEventCounts,
  listCrawlSessionRecentEventsChronological,
} from '@/lib/repository'

export function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return context.params.then(({ id }) => {
    const crawlSession = getCrawlSessionById(id)

    if (!crawlSession) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    const eventCounts = listCrawlSessionEventCounts(id)

    const recentEvents = listCrawlSessionRecentEventsChronological(id, 40)

    return NextResponse.json({
      crawlSession,
      sourcingTask: crawlSession.sourcingTaskId ? getSourcingTaskById(crawlSession.sourcingTaskId) : null,
      recentEvents,
      eventCounts,
      milestones: buildRuntimeMilestones(eventCounts),
      item: crawlSession,
      events: recentEvents,
      generatedAt: new Date().toISOString(),
    })
  })
}
