import type { Resource, ResourceFolder } from '../../shared/resources'

/** What the panel showed last. It closes with every touch on the canvas, so opening it again starts here and refreshes behind. */
export const remembered: { resources: Resource[]; folders: ResourceFolder[] } = { resources: [], folders: [] }

/** Adds one page of the server's list. The last page also removes what the server no longer has. */
export function mergePage(items: Resource[], page: Resource[], seen: Set<string>, last: boolean): Resource[] {
	for (const resource of page) seen.add(resource.id)
	const merged = [...new Map([...items, ...page].map((resource) => [resource.id, resource])).values()]
	return last ? merged.filter((resource) => seen.has(resource.id)) : merged
}
