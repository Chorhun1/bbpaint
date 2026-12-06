// The language in use, as state, so every t() in a template updates when it changes.
type Dict = { [key: string]: string | Dict };
export const lang = $state<{ id: string; dict: Dict | null }>({ id: 'ko', dict: null });
