import { useQuery } from '@tanstack/react-query';
import { previewMode } from '../../preview';
import { api } from '../../services/api';

/** O que a pessoa pode fazer num projeto: perfil geral e papel no projeto já combinados pela API. */
export interface ProjectAccess {
  canManageSprint: boolean;
  canCreateTasks: boolean;
  canEditTasks: boolean;
  canMoveTasks: boolean;
  canComment: boolean;
  canLogTime: boolean;
  canAssign: boolean;
  canDeleteTasks: boolean;
  canEditWiki: boolean;
  canAnswerRequests: boolean;
  canScheduleSprint: boolean;
  canPlanBacklog: boolean;
  canViewReports: boolean;
  canCreateReports: boolean;
  canManageProject: boolean;
  canArchiveProject: boolean;
  canManageBoards: boolean;
  canDeleteBoards: boolean;
}

const uniform = (value: boolean): ProjectAccess => ({
  canManageSprint: value, canCreateTasks: value, canEditTasks: value, canMoveTasks: value, canComment: value,
  canLogTime: value, canAssign: value, canDeleteTasks: value, canEditWiki: value, canAnswerRequests: value,
  canScheduleSprint: value, canPlanBacklog: value, canViewReports: value, canCreateReports: value,
  canManageProject: value, canArchiveProject: value, canManageBoards: value, canDeleteBoards: value,
});

export const noProjectAccess = uniform(false);
export const fullProjectAccess = uniform(true);

/** Enquanto a permissão não chega, nada é liberado: o botão não aparece para depois sumir. */
export function useProjectAccess(projectId: string | null | undefined): ProjectAccess & { isLoaded: boolean } {
  const query = useQuery({
    queryKey: ['project-access', projectId ?? ''],
    queryFn: () => api.getProjectAccess(projectId!),
    enabled: !previewMode && Boolean(projectId),
  });
  if (previewMode) return { ...fullProjectAccess, isLoaded: true };
  return { ...noProjectAccess, ...query.data, isLoaded: query.isSuccess };
}

export interface OrganizationAccess {
  role: number;
  allowedPermissions: number[];
  canCreateTasks?: boolean;
  canEditTasks?: boolean;
  canViewReports?: boolean;
}

const PERMISSION = { create: 2, edit: 3, delete: 4, createReport: 11, manageMembers: 13 } as const;

/** Capacidades na organização; gestão usa o escopo da organização, que o Membro não tem. */
export function useOrganizationAccess() {
  const query = useQuery<OrganizationAccess>({
    queryKey: ['organization', 'access'],
    queryFn: () => api.getOrganizationAccess(),
    enabled: !previewMode,
  });
  const has = (permission: number) => previewMode || (query.data?.allowedPermissions.includes(permission) ?? false);
  return {
    isLoaded: previewMode || query.isSuccess,
    canCreate: has(PERMISSION.create),
    canEdit: has(PERMISSION.edit),
    canDelete: has(PERMISSION.delete),
    canManageMembers: has(PERMISSION.manageMembers),
    canViewReports: previewMode || query.data?.canViewReports === true,
    canCreateReports: has(PERMISSION.createReport),
    canCreateTasks: previewMode || query.data?.canCreateTasks === true,
    canLogTime: previewMode || query.data?.canEditTasks === true,
  };
}
