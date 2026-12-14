# Data model
Workspace owns opportunities, contacts, evidence, tasks and weekly goals. Membership pairs user and workspace with owner or collaborator role. Only owners manage membership.
Deduplicate opportunities by workspace, source and external ID. Flag similar employer and title pairs for review. Each application references an opportunity and has immutable material versions. Approval references version, reviewer and timestamp. Editing creates a new version requiring fresh approval. Record submission separately with a unique application ID to prevent double counting.
