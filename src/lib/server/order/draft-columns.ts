// Canvas snapshots have a separate on-demand endpoint. Avoid retrieving
// every production drawing when opening the calendar or order list.
export const DRAFT_COLUMNS = 'id,po_number,client,title,due_date,loading_date,cdr_file_id,pdf_file_id,status,notes,priority,delivery_address,delivery_contact,delivery_phone,delivery_preset_id,created_by,created_at,updated_at,metadata,updated_by,is_rd,rd_notes,badges,price,completed_at,rd_label,internal_ref,confirmed_at,confirmed_by,dispatched_at,dispatched_by,archived_at,voided_at,voided_by,voided_reason,reissued_from_id,rework_count';
