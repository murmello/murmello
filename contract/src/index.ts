import { agentRouteSchemas, agentRoutes } from './agent-routes.ts';
import { ceilingRoutes } from './ceiling-routes.ts';
import { cloudRoutes } from './cloud-routes.ts';
import { computerRoutes } from './computer-routes.ts';
import { countRoutes } from './count-routes.ts';
import { egressRoutes } from './egress-routes.ts';
import { engineRoutes } from './engine-routes.ts';
import { linkRoutes } from './link-routes.ts';
import { orchestratorRoutes } from './orchestrator-routes.ts';
import { profileRoutes } from './profile-routes.ts';
import { repositoryRoutes } from './repository-routes.ts';
import { sandboxRoutes } from './sandbox-routes.ts';
import { workspaceRoutes } from './workspace-routes.ts';

export * from './agent-routes.ts';
export * from './agents.ts';
export * from './ceiling-routes.ts';
export * from './cloud-routes.ts';
export * from './command.ts';
export * from './computer-routes.ts';
export * from './conversation.ts';
export * from './count-routes.ts';
export * from './egress-routes.ts';
export * from './engine-routes.ts';
export * from './link-routes.ts';
export * from './orchestrator-routes.ts';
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
  ...orchestratorRoutes,
  ...workspaceRoutes,
  ...computerRoutes,
  ...egressRoutes,
  ...sandboxRoutes,
  ...repositoryRoutes,
  ...linkRoutes,
  ...ceilingRoutes,
  ...cloudRoutes,
  ...countRoutes,
];

export const routeSchemas = agentRouteSchemas;
