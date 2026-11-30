import { describe, expect, it } from 'vitest';
import {
	resolveCollaborationVisibility,
	showCollabServiceForViewer,
} from './collaboration-visibility';

describe('collaboration visibility', () => {
	it('defaults all services on when collaboration is unset', () => {
		const vis = resolveCollaborationVisibility({ enableComments: true } as never);
		expect(vis.comments.enabled).toBe(true);
		expect(vis.tasks.enabled).toBe(true);
		expect(vis.activity.enabled).toBe(true);
	});

	it('hides a disabled service even for album moderators', () => {
		const vis = resolveCollaborationVisibility({
			enableComments: true,
			collaboration: {
				comments: { enabled: false },
				tasks: { enabled: false },
				activity: { enabled: false },
			},
		} as never);
		expect(showCollabServiceForViewer(vis, 'comments', true, true)).toBe(false);
		expect(showCollabServiceForViewer(vis, 'tasks', true, true)).toBe(false);
		expect(showCollabServiceForViewer(vis, 'activity', true, true)).toBe(false);
	});

	it('lets a moderator see an enabled service when visitors cannot', () => {
		const vis = resolveCollaborationVisibility({
			enableComments: true,
			collaboration: {
				comments: { enabled: true, public: false, authenticated: false },
			},
		} as never);
		expect(showCollabServiceForViewer(vis, 'comments', false, false)).toBe(false);
		expect(showCollabServiceForViewer(vis, 'comments', true, true)).toBe(true);
	});
});
