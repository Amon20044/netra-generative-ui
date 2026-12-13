import { createRunRoute } from 'netra-engine/agent';
import { agent } from '../../lib/agent';
import { sessionOwner } from '../../lib/access';

export const dynamic = 'force-dynamic';

/**
 * The run's control plane.
 *   GET  /api/run?id=<run>&after=<seq>   resume or replay a run's events (run protocol, SSE; `id:` is the seq)
 *   POST /api/run  {id, command}          {type:"cancel"} stops the models and tools; {type:"approve"|"reject", callId} answers an approval
 * A run belongs to the session that started it (X-Session-Id): anyone else gets "unknown run".
 */
const route = createRunRoute({ agent, owner: (request) => sessionOwner(request) });

export const GET = route.GET;
export const POST = route.POST;
