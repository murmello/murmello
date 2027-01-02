import { agentRouteSchemas, agentRoutes } from './agent-routes.ts';
import { computerRoutes } from './computer-routes.ts';
import { egressRoutes } from './egress-routes.ts';
import { engineRoutes } from './engine-routes.ts';
import { linkRoutes } from './link-routes.ts';
import { profileRoutes } from './profile-routes.ts';
import { repositoryRoutes } from './repository-routes.ts';
import { sandboxRoutes } from './sandbox-routes.ts';
import { workspaceRoutes } from './workspace-routes.ts';

export * from './agent-routes.ts';
export * from './agents.ts';
export * from './command.ts';
export * from './computer-routes.ts';
export * from './conversation.ts';
export * from './egress-routes.ts';
export * from './engine-routes.ts';
export * from './link-routes.ts';
export * from './profile-routes.ts';
export * from './repository-routes.ts';
export * from './route.ts';
export * from './sandbox-routes.ts';
export * from './version.ts';
export * from './workspace-routes.ts';

export const routes = [
  ...engineRoutes,
  ...agentRoutes,
  ...profileRoutes,
  ...workspaceRoutes,
  ...computerRoutes,
  ...egressRoutes,
  ...sandboxRoutes,
  ...repositoryRoutes,
  ...linkRoutes,
];

export const routeSchemas = agentRouteSchemas;
