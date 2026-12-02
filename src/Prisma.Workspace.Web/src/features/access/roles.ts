export type RoleOption = readonly [id: number, label: string];

/** Perfis oferecidos hoje. */
export const organizationRoles: RoleOption[] = [
  [1, 'Administrador'], [2, 'Gestor'], [6, 'Membro'], [8, 'Externo'],
];

const legacyOrganizationRoles: RoleOption[] = [
  [3, 'Gerente de projeto'], [4, 'Scrum Master'], [5, 'Product Owner'],
  [7, 'Desenvolvedor'], [9, 'Cliente'], [10, 'Visualizador'],
];

/** Papéis no projeto oferecidos hoje. */
export const projectRoles: RoleOption[] = [
  [1, 'Somente leitura'], [2, 'Membro'], [5, 'Gestor'],
];

const legacyProjectRoles: RoleOption[] = [[3, 'Scrum Master'], [4, 'Product Owner']];

const labelOf = (current: RoleOption[], legacy: RoleOption[], suffix: string) => (id: number) =>
  current.find(([value]) => value === id)?.[1]
  ?? (legacy.some(([value]) => value === id) ? `${legacy.find(([value]) => value === id)![1]} (${suffix})` : String(id));

export const organizationRoleLabel = labelOf(organizationRoles, legacyOrganizationRoles, 'perfil antigo');
export const projectRoleLabel = labelOf(projectRoles, legacyProjectRoles, 'papel antigo');

/** Lista do seletor: os atuais e, se a pessoa ainda tiver um antigo, o valor dela. */
const withCurrent = (roles: RoleOption[], label: (id: number) => string) => (current?: number): RoleOption[] =>
  current === undefined || roles.some(([id]) => id === current) ? roles : [[current, label(current)], ...roles];

export const organizationRoleOptions = withCurrent(organizationRoles, organizationRoleLabel);
export const projectRoleOptions = withCurrent(projectRoles, projectRoleLabel);
