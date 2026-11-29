export const CDR_SOURCE_MAX_BYTES = 30 * 1024 * 1024;
export const CDR_SOURCE_MIME = 'application/vnd.corel-draw';
export const isCdrName = (name: string) => /\.cdr$/i.test(name);
