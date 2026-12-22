// 端末内の保存に使うファイル API（PC のブラウザ）。
//
// なぜ必要か:
//   expo-file-system の web 実装は console.warn を出すだけの空のスタブで、
//   読み書きが一切できない。records.ts は Directory / File を 50 箇所以上で
//   使っているため、ここで同じ形の実装を用意し、呼ぶ側を変えずに済ませる。
//
// localStorage を選んだ理由:
//   閲覧（サーバーの名刺・会話）に必要なのは、下書きの索引やタグなど
//   小さなテキストだけ。IndexedDB は非同期 API なので exists や size を
//   同期で返せず、呼ぶ側の書き換えが要る。localStorage は同期で読めるので
//   expo-file-system の形をそのまま再現できる。
//   代わりに 5MB 前後の上限があり、写真や音声は入らない（§制限）。
//
// 制限:
//   - 写真・音声は保存できない。PC では撮影・録音を使わない前提。
//   - uri は native の file:// と違い、画像の表示には使えない。

type Entry = { kind: 'file'; text: string } | { kind: 'dir' };
type Tree = Record<string, Entry>;

const STORE_KEY = 'karabinder-files';

// 直前に読んだ木。exists や list() のたびに保存領域全体を JSON.parse すると、
// 名刺が増えるほど一覧が遅くなるため、1 回分だけ覚えておく。
// 同じタブの書き込みでは下の writeTree が入れ替える。
let cached: { raw: string; tree: Tree } | null = null;

function readTree(): Tree {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(STORE_KEY) ?? '';
    // 別のタブが書き換えた場合も raw が変わるので、ここで気づける。
    if (cached && cached.raw === raw) return cached.tree;
    const tree = raw ? (JSON.parse(raw) as Tree) : {};
    cached = { raw, tree };
    return tree;
  } catch {
    // 壊れた JSON やプライベートウィンドウでは、空として扱う。
    return {};
  }
}

function writeTree(tree: Tree) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) throw new Error('localStorage が無い');
    const raw = JSON.stringify(tree);
    window.localStorage.setItem(STORE_KEY, raw);
    cached = { raw, tree };
  } catch (cause) {
    // 保存できなかったことは、握りつぶさずに呼び出し側へ伝える。
    // 黙って捨てると、下書きやタグが保存されたように見えて、
    // 読み直したときに消えている（利用者にはエラーも出ない）。
    cached = null;
    throw new Error(
      'このブラウザではこれ以上保存できません。不要な下書きを消すか、スマホで操作してください。',
      { cause },
    );
  }
}

// '/document/karabinder-accounts/xxx' のような正規化した絶対パスにする。
function toPath(parts: (string | Entity)[]): string {
  const segments: string[] = [];
  for (const part of parts) {
    const text = typeof part === 'string' ? part : part.path;
    for (const piece of text.split('/')) {
      if (piece && piece !== '.') segments.push(piece);
    }
  }
  return '/' + segments.join('/');
}

function childrenOf(path: string, tree: Tree) {
  const prefix = path === '/' ? '/' : path + '/';
  const names = new Set<string>();
  for (const key of Object.keys(tree)) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    if (rest) names.add(rest.split('/')[0]);
  }
  return [...names];
}

/** File と Directory に共通する部分。 */
abstract class Entity {
  readonly path: string;

  constructor(...parts: (string | Entity)[]) {
    this.path = toPath(parts);
  }

  get name() {
    return this.path.split('/').filter(Boolean).pop() ?? '';
  }

  // native の file:// とは別物。表示には使えないが、
  // 文字列として持ち回る箇所があるので形だけ揃える。
  get uri() {
    return 'karabinder-web://' + this.path.replace(/^\//, '');
  }

  get parentDirectory(): Directory {
    const segments = this.path.split('/').filter(Boolean);
    segments.pop();
    return new Directory('/' + segments.join('/'));
  }

  /**
   * 移動・複製の行き先のパスを決める。
   *
   * native と同じ規則にそろえる: 相手が「既にあるディレクトリ」なら
   * その下に同じ名前で入れ、そうでなければ相手のパスに名前を変える。
   * File と Directory で意味が食い違わないよう、1 箇所にまとめる。
   */
  protected destinationFor(target: Entity) {
    return readTree()[target.path]?.kind === 'dir' ? target.path + '/' + this.name : target.path;
  }

  /** 自分と、自分より下にあるものを全部消す。 */
  delete() {
    const tree = readTree();
    const prefix = this.path + '/';
    for (const key of Object.keys(tree)) {
      if (key === this.path || key.startsWith(prefix)) delete tree[key];
    }
    writeTree(tree);
  }
}

export class Directory extends Entity {
  get exists() {
    return readTree()[this.path]?.kind === 'dir';
  }

  /** 途中の階層もまとめて作る（native の intermediates: true と同じ）。 */
  create(_options?: { intermediates?: boolean; idempotent?: boolean }) {
    const tree = readTree();
    const segments = this.path.split('/').filter(Boolean);
    let current = '';
    for (const segment of segments) {
      current += '/' + segment;
      if (tree[current]?.kind !== 'file') tree[current] = { kind: 'dir' };
    }
    writeTree(tree);
  }

  /** 直下のものを返す。native と同じく同期。 */
  list(): (Directory | File)[] {
    const tree = readTree();
    return childrenOf(this.path, tree).map((name) => {
      const child = this.path + '/' + name;
      return tree[child]?.kind === 'file' ? new File(child) : new Directory(child);
    });
  }

  createDirectory(name: string) {
    const child = new Directory(this.path, name);
    child.create();
    return child;
  }

  createFile(name: string, _mimeType?: string | null) {
    const child = new File(this.path, name);
    child.create();
    return child;
  }

  /** 中身ごと移す。 */
  async move(target: Directory | File) {
    const tree = readTree();
    const destination = this.destinationFor(target);
    const prefix = this.path + '/';
    for (const key of Object.keys(tree)) {
      if (key !== this.path && !key.startsWith(prefix)) continue;
      tree[destination + key.slice(this.path.length)] = tree[key];
      delete tree[key];
    }
    writeTree(tree);
  }
}

export class File extends Entity {
  get exists() {
    return readTree()[this.path]?.kind === 'file';
  }

  get size() {
    const entry = readTree()[this.path];
    // native はバイト数を返す。UTF-8 でのバイト数に合わせる。
    return entry?.kind === 'file' ? new TextEncoder().encode(entry.text).length : 0;
  }

  create(_options?: { overwrite?: boolean; intermediates?: boolean }) {
    const tree = readTree();
    if (tree[this.path]?.kind !== 'file') tree[this.path] = { kind: 'file', text: '' };
    writeTree(tree);
  }

  async write(content: string | Uint8Array) {
    if (typeof content !== 'string') {
      // 画像・音声はこの保存先に入らない。黙って壊れるより、
      // 呼んだ場所が分かるように落とす。
      throw new Error('このブラウザではファイルの保存に対応していません。');
    }
    const tree = readTree();
    tree[this.path] = { kind: 'file', text: content };
    writeTree(tree);
  }

  async text() {
    const entry = readTree()[this.path];
    if (entry?.kind !== 'file') throw new Error('ファイルが見つかりません: ' + this.path);
    return entry.text;
  }

  async bytes() {
    return new TextEncoder().encode(await this.text());
  }

  async move(target: Directory | File) {
    const tree = readTree();
    const entry = tree[this.path];
    if (!entry) return;
    const destination = this.destinationFor(target);
    tree[destination] = entry;
    delete tree[this.path];
    writeTree(tree);
  }

  async copy(target: Directory | File) {
    const tree = readTree();
    const entry = tree[this.path];
    if (!entry) throw new Error('このブラウザではファイルの複製に対応していません。');
    const destination = this.destinationFor(target);
    tree[destination] = entry;
    writeTree(tree);
  }
}

export const Paths = {
  // native の document / cache に当たる置き場所。
  // 名前を分けておくと、records.ts 側の組み立てがそのまま使える。
  get document() {
    return new Directory('/document');
  },
  get cache() {
    return new Directory('/cache');
  },
};
