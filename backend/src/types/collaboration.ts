export const COLLABORATOR_PERMISSIONS = ['VIEW', 'EDIT'] as const
export type CollaboratorPermission = (typeof COLLABORATOR_PERMISSIONS)[number]

export interface SafeCollaborator {
  salesRepId: string
  permission: CollaboratorPermission
}
