export interface Cache {
  [key: string]: string;
  size: number;
  get(key: string): string;
}

export type Lookup = {
  [id: number]: string;
};
