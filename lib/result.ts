export type Result<Value, ErrorKind> =
	| { ok: true; value: Value }
	| { ok: false; error: ErrorKind };
