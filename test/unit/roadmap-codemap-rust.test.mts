// Rust in the code map: `kermach code` finds functions, structs and methods of .rs files and the places they are called from.
// A small cargo project is written to a temporary folder, its map is built by the real builder and the built CLI reads it
// (`pnpm run build` before the tests); an old map is replaced by the real map process.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const CODEMAP = path.join(ROOT, 'plugins', 'roadmap', 'codemap');
const VENDOR = path.join(CODEMAP, 'vendor');
const cm = require(path.join(CODEMAP, 'index.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-rust-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));
const mapFile = (root: string) => path.join(root, '.kermach', 'codemap', 'map.jsonl');

/** A project folder with these files, and a map of them. */
async function mapped(name: string, files: Record<string, string>): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.dirname(mapFile(root)), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  cm.writeMap(mapFile(root), await cm.build(root));
  return root;
}

/** `kermach code …` in the folder, in a clean environment. */
function code(root: string, ...args: string[]) {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(process.execPath, [CLI, 'code', ...args], {
    cwd: root,
    env: guard.childOptions({
      ...env,
      KERMACH_PIPE: guard.mintPipe('test'),
      KERMACH_DATA: path.join(work, 'data'),
      APPDATA: path.join(work, 'appdata'),
    }),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return { status: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.split('\n').map((l) => l.trim()) };
}

// The sample marks its own calls: `//> name` is an exact call of `name` on that line, `//? name` a call that is only "maybe" its.
// A line without a mark must not be named, so everything a mark does not say is checked too.
const LIB = `mod board;
pub mod util;
mod extra;
pub use board::Board;
use util::{clean, text, text::trim as cut};

pub const LIMIT: usize = 10;
static mut COUNT: usize = 0;
pub type Name = String;

macro_rules! shout {
    ($x:expr) => {
        println!("{}", helper($x)) //> helper
    };
}

/// Runs everything.
#[inline]
pub fn run<T: Into<String>>(name: T) -> usize {
    let mut b = Board::new(name.into()); //> Board.new
    b.push(LIMIT); //> LIMIT //? Board.push
    clean("x"); //> clean
    cut("x"); //> trim
    text::trim("y"); //> trim
    crate::util::text::trim("z"); //> trim
    self::util::text::trim("z"); //> trim
    util::parse::<u8>("1"); //> parse
    shout!(helper(2)); //> shout //> helper
    println!("{} {}", helper(1), b.total(3)); //> helper //> Board.total
    let all: Vec<usize> = (0..LIMIT).map(helper).collect(); //> LIMIT //> helper
    let more = vec![Board::new("a"), text::trim("b"), LIMIT]; //> Board.new //> trim //> LIMIT
    let corner = Corner { x: 1, y: 2 }; //> Corner
    let point = Point(1, 2); //> Point
    b.total(all.len()) //> Board.total
}

fn helper(n: usize) -> usize {
    fn inner(n: usize) -> usize {
        n
    }
    inner(n) //> inner
}

pub struct Corner {
    x: i32,
    y: i32,
}
pub struct Point(i32, i32);

/// None of these calls is a call of the project.
fn foreign(helper: usize, s: &str) {
    let v: Vec<u8> = Vec::new();
    let t = String::new();
    s.trim();
    format!("{}", s);
    drop(helper);
    std::mem::drop(s.parse::<u8>());
    let clean = 1;
    text::keep(clean);
    println!("helper(1) {}", s.trim());
}

pub fn format() {}

#[cfg(any(test, feature = "helper"))]
mod tests {
    use super::*;

    #[test]
    fn adds() {
        assert_eq!(helper(1), 1); //> helper
        assert!(super::helper(1) == Board::new("t").total(2)); //> helper //> Board.new //> Board.total
        format(); //> format
    }
}
`;
const BOARD = `use super::util::text::{self, *};
use std::fmt;

#[derive(Debug, Clone, Default)]
pub struct Board<T> {
    items: Vec<T>,
}

pub enum Shape {
    Circle(f64),
    Square { side: f64 },
}

pub trait Count {
    const START: usize;
    fn count(&self) -> usize;
    fn twice(&self) -> usize {
        self.count() * 2 //> Count.count
    }
}

impl<T: Into<String>> Board<T> {
    pub const WIDTH: usize = 3;

    pub fn new(name: T) -> Self {
        trim("n"); //> trim
        Self::check(Self::WIDTH); //> Board.check //> Board.WIDTH
        Self { items: vec![name] } //> Board
    }
    fn check(n: usize) {}
    pub fn push(&mut self, n: usize) {
        self.total(n); //> Board.total
        self.items.push(n); //? Board.push
        self.describe(); //> Board.describe
    }
    pub async fn total(&self, n: usize) -> usize {
        let f = |total: usize| total + crate::LIMIT; //> LIMIT
        f(n)
    }
}

impl<T> Count for Board<T> {
    const START: usize = 1;
    fn count(&self) -> usize {
        self.items.iter().map(Board::check); //> Board.check
        match self.items.len() {
            Board::WIDTH => 1, //> Board.WIDTH
            _ => crate::helper(1), //> helper
        }
    }
}

impl<T> fmt::Display for Board<T> {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        Shape::Circle(1.0);
        f.write_str(text::trim("d")) //> trim
    }
}
`;
const RUST = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/side-kit"]\n',
  'src/lib.rs': LIB,
  'src/board.rs': BOARD,
  // An impl in another file than its struct.
  'src/extra.rs': `use crate::board::Board;
impl<T> Board<T> {
    pub fn describe(&self) {
        self.total(1); //> Board.total
    }
}
type Desk = Board<String>;
fn desk() -> Desk {
    Desk::new("d") //> Board.new
}
fn f() {}
`,
  'src/util/mod.rs': `pub mod text;
pub use text::trim;
pub fn clean(s: &str) {
    trim(s); //> trim
    super::helper(1); //> helper
}
pub fn parse<T>(s: &str) {}
`,
  'src/util/text.rs': `pub fn trim(s: &str) -> &str {
    super::clean(s); //> clean
    s
}
pub fn keep(n: i32) {}
`,
  'src/main.rs': `use crate::cli::start as begin;
mod cli {
    pub fn start() {}
}
fn main() {
    begin(); //> start
    side_kit::open(); //> open
}
`,
  'crates/side-kit/src/lib.rs': `pub mod door;
pub use door::*;
`,
  'crates/side-kit/src/door.rs': 'pub fn open() {}\n',
  'crates/side-kit/tests/api.rs': `mod common;
use side_kit::door::open;
#[test]
fn opens() {
    common::setup(); //> setup
    open(); //> open
    side_kit::open(); //> open
}
`,
  'crates/side-kit/tests/common/mod.rs': 'pub fn setup() {}\n',
};

/** Where the sample marks calls of this name. */
function marked(name: string, sign: '>' | '?'): string[] {
  const out: string[] = [];
  for (const [file, text] of Object.entries(RUST))
    text.split('\n').forEach((l, i) => {
      if (l.split('//').some((m) => m.trim() === `${sign} ${name}`)) out.push(`${file}:${i + 1}`);
    });
  return out.sort();
}
/** The names that have marks. */
const NAMES = [
  ...new Set(Object.values(RUST).flatMap((t) => [...t.matchAll(/\/\/[>?] ([\w.]+)/g)].map((m) => m[1]!))),
].sort();

/** The places of an answer about calls: the exact ones and those that are "maybe". */
function places(a: ReturnType<typeof code>) {
  const exact: string[] = [];
  const maybe: string[] = [];
  for (const l of a.lines) {
    const m = /^([\w./-]+\.rs:\d+)( возможно)?$/.exec(l);
    if (m) (m[2] ? maybe : exact).push(m[1]!);
  }
  return { exact: exact.sort(), maybe: maybe.sort() };
}

describe('Rust in the code map', { timeout: 120000 }, () => {
  let root = '';
  beforeAll(async () => {
    root = await mapped('sample', RUST);
  }, 120000);
  /** The line of a file of the sample that starts with this text. */
  const lineOf = (file: keyof typeof RUST, start: string) =>
    RUST[file].split('\n').findIndex((l) => l.trim().startsWith(start)) + 1;

  it('find: functions, methods, types, constants and macros, each with its lines', () => {
    const at = (file: keyof typeof RUST, start: string, lines: number) => {
      const n = lineOf(file, start);
      return `${file}:${lines > 1 ? `${n}-${n + lines - 1}` : n}`;
    };
    for (const [name, row] of [
      ['helper', `${at('src/lib.rs', 'fn helper', 6)} function helper`],
      ['inner', `${at('src/lib.rs', 'fn inner', 3)} function helper.inner`],
      ['run', `${at('src/lib.rs', 'pub fn run', 17)} function run`],
      ['adds', `${at('src/lib.rs', 'fn adds', 5)} function tests.adds`],
      ['Point', `${at('src/lib.rs', 'pub struct Point', 1)} struct Point`],
      ['Corner', `${at('src/lib.rs', 'pub struct Corner', 4)} struct Corner`],
      ['Name', `${at('src/lib.rs', 'pub type Name', 1)} type Name`],
      ['LIMIT', `${at('src/lib.rs', 'pub const LIMIT', 1)} const LIMIT`],
      ['COUNT', `${at('src/lib.rs', 'static mut COUNT', 1)} variable COUNT`],
      ['shout', `${at('src/lib.rs', 'macro_rules!', 5)} macro shout`],
      ['Board', `${at('src/board.rs', 'pub struct Board', 3)} struct Board`],
      ['Shape', `${at('src/board.rs', 'pub enum Shape', 4)} enum Shape`],
      ['Count', `${at('src/board.rs', 'pub trait Count', 7)} trait Count`],
      ['new', `${at('src/board.rs', 'pub fn new', 5)} method Board.new`],
      ['total', `${at('src/board.rs', 'pub async fn total', 4)} method Board.total`],
      ['Board.WIDTH', `${at('src/board.rs', 'pub const WIDTH', 1)} const Board.WIDTH`],
      ['Board.describe', `${at('src/extra.rs', 'pub fn describe', 3)} method Board.describe`],
      ['Count.twice', `${at('src/board.rs', 'fn twice', 3)} method Count.twice`],
    ] as const) {
      const a = code(root, 'find', name);
      expect(a.status, `${name}\n${a.out}${a.err}`).toBe(0);
      expect(a.lines, name).toContain(row);
      expect(a.out, name).toContain('показано 1 из 1\n');
    }
  });

  it('a name may be written as in Rust', () => {
    expect(code(root, 'find', 'Board::new').lines[0]).toBe(code(root, 'find', 'Board.new').lines[0]);
    expect(code(root, 'callers', 'Board::new', '--count').lines[0]).toBe(
      `показано 0 из ${marked('Board.new', '>').length} (только счёт)`,
    );
    expect(code(root, 'find', 'shout!').lines[0]).toBe(code(root, 'find', 'shout').lines[0]);
  });

  it.each(NAMES)('callers %s: every marked place and no other', (name) => {
    const a = code(root, 'callers', name, '--short');
    expect(a.status, a.out + a.err).toBe(0);
    expect(places(a)).toEqual({ exact: marked(name, '>'), maybe: marked(name, '?') });
  });

  it('callers: who calls, and how', () => {
    const row = (name: string, text: string) => expect(code(root, 'callers', name).lines, name).toContain(text);
    const at = (file: keyof typeof RUST, start: string) => `${file}:${lineOf(file, start)}`;
    row('helper', `${at('src/lib.rs', 'assert_eq!')} function tests.adds`);
    row('helper', `${at('src/lib.rs', 'println!("{}", helper($x))')} macro shout`);
    row('helper', `${at('src/lib.rs', 'let all')} function run значением`);
    row('Board.check', `${at('src/board.rs', 'Self::check')} method Board.new`);
    row('Corner', `${at('src/lib.rs', 'let corner')} function run new`);
    row('LIMIT', `${at('src/board.rs', 'let f = |total')} method Board.total значением`);
  });

  it('calls: what a method calls, in other files too', () => {
    const a = code(root, 'calls', 'Board.push');
    expect(a.status, a.err).toBe(0);
    const to = (file: keyof typeof RUST, start: string, end: number, what: string) =>
      `${file}:${lineOf(file, start)}-${lineOf(file, start) + end - 1} ${what}`;
    expect(a.lines).toContain(
      `src/board.rs:${lineOf('src/board.rs', 'self.describe')} → ${to('src/extra.rs', 'pub fn describe', 3, 'method Board.describe')}`,
    );
    expect(a.lines).toContain(
      `src/board.rs:${lineOf('src/board.rs', 'self.total')} → ${to('src/board.rs', 'pub async fn total', 4, 'method Board.total')}`,
    );
  });

  it('words: the text of .rs files is searched, and nothing is said about a language without a parser', () => {
    const a = code(root, 'words', 'side_kit open');
    expect(a.status, a.err).toBe(0);
    expect(a.out).toContain('crates/side-kit/tests/api.rs');
    expect(a.out).not.toContain('программа не разбирает');
    expect(code(root, '--help').out).not.toContain('.rs');
  });

  it('a declaration made by a macro is not in the map: find shows its line first', async () => {
    const r = await mapped('made', {
      'src/lib.rs': 'fn f(x: Flags) {}\nbitflags! {\n    pub struct Flags: u8 {\n        const A = 1;\n    }\n}\n',
    });
    const a = code(r, 'find', 'Flags', '--short');
    expect(a.lines.filter((l) => l.startsWith('src/'))).toEqual(['src/lib.rs:3', 'src/lib.rs:1']);
  });

  it('modules that re-export each other: a name is found, an absent one does not hang', async () => {
    const all = Array.from({ length: 40 }, (_, i) => i);
    const r = await mapped('circle', {
      'src/lib.rs': `${all.map((i) => `mod m${i};`).join('\n')}\nfn go() {\n    m0::there();\n    m0::absent();\n}\n`,
      ...Object.fromEntries(
        all.map((i) => [
          `src/m${i}.rs`,
          `${all
            .filter((j) => j !== i)
            .map((j) => `pub use super::m${j}::*;`)
            .join('\n')}\n${i === 39 ? 'pub fn there() {}\n' : ''}`,
        ]),
      ),
      'src/other.rs': 'mod a {\n    fn absent() {}\n}\n',
    });
    expect(places(code(r, 'callers', 'there', '--short'))).toEqual({ exact: ['src/lib.rs:42'], maybe: [] });
    expect(places(code(r, 'callers', 'absent', '--short'))).toEqual({ exact: [], maybe: ['src/lib.rs:43'] });
  });

  /** The callers of a name in a small project. */
  const callersIn = (r: string) => (name: string) => places(code(r, 'callers', name, '--short'));

  it('impl dyn Trait: its functions are methods of the trait', async () => {
    const r = await mapped('dyn', {
      'src/lib.rs': `pub mod shape;
use shape::Shape;
fn go(s: &dyn Shape) {
    s.describe_it();
    <dyn Shape>::make_it();
    <dyn Shape + Send>::send_it();
    <dyn shape::Shape as Shape>::make_it();
}
struct Dot;
fn other() {
    Dot::describe_it();
}
`,
      'src/shape.rs': `pub trait Shape {
    fn area(&self) -> f64;
}
impl dyn Shape {
    pub fn describe_it(&self) {
        self.area();
        Self::make_it();
    }
    pub fn make_it() {}
}
impl dyn Shape + Send + 'static {
    pub fn send_it() {}
}
impl (dyn Shape + Sync) {
    pub fn sync_it(&self) {}
}
impl<'a> dyn self::Shape + 'a {
    pub fn life_it(&self) {}
}
`,
    });
    for (const name of ['describe_it', 'make_it', 'send_it', 'sync_it', 'life_it']) {
      const a = code(r, 'find', name);
      expect(a.lines[0]!.startsWith('src/shape.rs:'), a.out).toBe(true);
      expect(a.lines[0]!.endsWith(` method Shape.${name}`), a.out).toBe(true);
    }
    const callers = callersIn(r);
    // Dot::describe_it(): the method is of dyn Shape, a type with the trait does not get it.
    expect(callers('Shape::describe_it')).toEqual({ exact: ['src/lib.rs:4'], maybe: [] });
    expect(callers('make_it')).toEqual({ exact: ['src/lib.rs:5', 'src/lib.rs:7', 'src/shape.rs:7'], maybe: [] });
    expect(callers('send_it')).toEqual({ exact: ['src/lib.rs:6'], maybe: [] });
    expect(callers('Shape.area')).toEqual({ exact: ['src/shape.rs:6'], maybe: [] });
    expect(code(r, 'calls', 'go').out).toContain('method Shape.describe_it');
  });

  it('impl for a slice, a tuple and other types without a name: methods, with the type as it is written', async () => {
    const r = await mapped('nameless', {
      'src/lib.rs': `trait Wide {
    fn wide(&self) {}
}
impl<T> Wide for [T] {
    fn wide(&self) {
        self.slice_it();
        Self::slice_it(self);
    }
}
impl<T> Slices for &mut [T] {
    fn slice_it(&self) {}
}
impl<A, B> Pairs for (A, std::sync::Arc<B>) {
    fn pair_it(&self) {}
}
impl Units for () {
    fn unit_it(&self) {}
}
impl Calls for fn(u8) -> u8 {
    fn call_it(&self) {}
}
impl<T> Points for *const T {
    fn point_it(&self) {}
}
fn go(a: &[u8]) {
    a.slice_it();
    <[u8]>::slice_it(a);
    (1, 2).pair_it();
    unit_it();
    a.wide();
}
impl Order for [u8] {
    fn cmp(&self, other: &Name) {
        self.cmp(other.as_bytes());
    }
}
`,
    });
    for (const [name, full] of [
      ['slice_it', '[T].slice_it'],
      ['pair_it', '(A, Arc<B>).pair_it'],
      ['unit_it', '().unit_it'],
      ['call_it', 'fn(u8) -> u8.call_it'],
      ['point_it', '*const T.point_it'],
      ['[T]::wide', '[T].wide'],
    ] as const) {
      const a = code(r, 'find', name);
      expect(a.lines[0]!.startsWith('src/lib.rs:'), a.out + a.err).toBe(true);
      expect(a.lines[0]!.endsWith(` method ${full}`), a.out).toBe(true);
    }
    const callers = callersIn(r);
    expect(callers('slice_it')).toEqual({
      exact: ['src/lib.rs:26', 'src/lib.rs:27', 'src/lib.rs:6', 'src/lib.rs:7'],
      maybe: [],
    });
    expect(callers('pair_it')).toEqual({ exact: ['src/lib.rs:28'], maybe: [] });
    // unit_it() without a receiver is some other function: a method is not called so.
    expect(callers('unit_it')).toEqual({ exact: [], maybe: [] });
    // a.wide() may be the one of the trait and the one of the slice.
    expect(callers('[T]::wide')).toEqual({ exact: [], maybe: ['src/lib.rs:30'] });
    // A slice has its own cmp() from the standard library.
    expect(callers('[u8].cmp')).toEqual({ exact: [], maybe: ['src/lib.rs:34'] });
  });

  it('two types with one name: a call through one is not surely a method of the other', async () => {
    const r = await mapped('namesakes', {
      'src/lib.rs': 'mod a;\nmod b;\nmod c;\nmod d;\n',
      'src/a.rs': `#[derive(Default, Clone)]
pub struct Config;
impl Config {
    fn go(&self) {
        Config::default();
        self.copy_it();
        self.far();
        Config::far();
    }
}
`,
      'src/b.rs': `pub struct Config;
impl Default for Config {
    fn default() -> Self {
        Config
    }
}
impl Config {
    fn copy_it(&self) {}
    fn own(&self) {
        Config::default();
        self.copy_it();
    }
}
`,
      // The type of a.rs has a method in one more file, through its import.
      'src/c.rs': 'use crate::a::Config;\nimpl Config {\n    pub fn far(&self) {}\n}\n',
      // Whose impl it is, the map does not know: such a call is not lost, it is "maybe".
      'src/d.rs': `struct Config;
impl crate::a::Config {
    pub fn odd() {}
}
fn go() {
    crate::a::Config::odd();
}
`,
    });
    const callers = callersIn(r);
    expect(callers('Config.default')).toEqual({ exact: ['src/b.rs:10'], maybe: ['src/a.rs:5'] });
    expect(callers('Config.copy_it')).toEqual({ exact: ['src/b.rs:11'], maybe: ['src/a.rs:6'] });
    expect(callers('Config.far')).toEqual({ exact: ['src/a.rs:7', 'src/a.rs:8'], maybe: [] });
    expect(callers('Config.odd')).toEqual({ exact: [], maybe: ['src/d.rs:6'] });
  });

  it('a type parameter is not a type of the project, a closure parameter hides a function, r# is not a part of a name', async () => {
    const r = await mapped('names', {
      'src/lib.rs': `struct T;
trait Fresh {
    fn fresh();
}
fn param<T: Fresh>() {
    T::fresh();
}
fn step(n: u8) {}
fn each(all: &[u8]) {
    all.iter().for_each(|step| step(1));
    all.iter().for_each(|other| step(2));
}
struct r#type;
impl r#type {
    fn r#match(&self) {}
}
fn raw(x: r#type) {
    x.r#match();
    r#type::r#match(&x);
    r#try();
}
fn r#try() {}
`,
    });
    const callers = callersIn(r);
    expect(callers('fresh')).toEqual({ exact: ['src/lib.rs:6'], maybe: [] });
    expect(callers('step')).toEqual({ exact: ['src/lib.rs:11'], maybe: [] });
    expect(code(r, 'find', 'match').lines[0]).toBe('src/lib.rs:15 method type.match');
    expect(callers('type.match')).toEqual({ exact: ['src/lib.rs:18', 'src/lib.rs:19'], maybe: [] });
    expect(callers('try')).toEqual({ exact: ['src/lib.rs:20'], maybe: [] });
  });

  it('a macro with a repetition: the calls inside $( … )* are found', async () => {
    const r = await mapped('repeated', {
      'src/lib.rs': `const LIMIT: usize = 1;
struct Kit;
impl Kit {
    fn make() {}
    fn named() {}
    fn run_it(&self) {}
}
fn only_here(n: i32) {}
fn deep(n: i32) {}
fn by_name(n: i32) {}
macro_rules! say {
    ($x:expr) => {};
}
macro_rules! tests {
    ($($name:ident: $v:expr, $($w:expr)*;)*) => {
        $(
            #[test]
            fn $name() {
                only_here($v);
                Kit::make();
                $v.run_it();
                say!(LIMIT);
                $( deep($w); )*
                [$v].map(by_name);
            }
        )*
    };
    ($t:ident) => {
        $t::named();
    };
}
`,
    });
    const callers = callersIn(r);
    expect(callers('only_here')).toEqual({ exact: ['src/lib.rs:19'], maybe: [] });
    expect(callers('Kit.make')).toEqual({ exact: ['src/lib.rs:20'], maybe: [] });
    expect(callers('Kit.run_it')).toEqual({ exact: ['src/lib.rs:21'], maybe: [] });
    expect(callers('say')).toEqual({ exact: ['src/lib.rs:22'], maybe: [] });
    expect(callers('LIMIT')).toEqual({ exact: ['src/lib.rs:22'], maybe: [] });
    expect(callers('deep')).toEqual({ exact: ['src/lib.rs:23'], maybe: [] });
    expect(callers('by_name')).toEqual({ exact: ['src/lib.rs:24'], maybe: [] });
    // What $t is, only those who call the macro know.
    expect(callers('Kit.named')).toEqual({ exact: [], maybe: ['src/lib.rs:29'] });
    expect(code(r, 'callers', 'only_here').lines).toContain('src/lib.rs:19 macro tests');
  });

  it('the text of a macro: &mut f() is a call; a declaration and a type before a bracket are not', async () => {
    const r = await mapped('tokens', {
      'src/lib.rs': `const KEEP: u8 = 1;
const LIMIT: u8 = 1;
struct Kit {
    n: u8,
}
fn make_it(n: u8) {}
fn go(x: u8) {
    take(&mut make_it(1));
    assert!(take(&mut make_it(2)));
    assert!(take(&mut Kit { n: 1 }));
    made! { static mut KEEP: u8 = 1; }
    made! { if x > LIMIT { x } }
    assert!(Kit::default().n == 1);
}
impl Default for Kit {
    fn default() -> Self { Kit { n: 1 } }
}
made! {
    fn a() -> Kit { b() }
    fn b<'a>() -> &'a mut Kit { a() }
    impl Show for &mut Kit { }
    impl<T> Kit { }
    fn make_it(n: u8) { }
}
`,
    });
    const callers = callersIn(r);
    expect(callers('make_it')).toEqual({ exact: ['src/lib.rs:8', 'src/lib.rs:9'], maybe: [] });
    expect(callers('Kit')).toEqual({ exact: ['src/lib.rs:10', 'src/lib.rs:16'], maybe: [] });
    // The grammar gives this name as a word of the language there.
    expect(callers('Kit.default')).toEqual({ exact: ['src/lib.rs:13'], maybe: [] });
    expect(callers('KEEP')).toEqual({ exact: [], maybe: [] });
    expect(callers('LIMIT')).toEqual({ exact: ['src/lib.rs:12'], maybe: [] });
  });

  it('a function by value: an assignment, let, a list, &f, a branch, a field, and the same in a macro', async () => {
    const r = await mapped('by-value', {
      'src/lib.rs': `mod kit;
fn cb(n: &u8) {}
fn go(x: u8, h: &mut Hooks, xs: &[u8]) {
    h.cb = cb;
    let g = cb;
    let all = [cb, kit::far];
    let pair = (cb, 1);
    let r = &cb;
    match x {
        1 => cb,
        2 => kit::far,
        _ => g,
    };
    let c = cb as fn(&u8);
    let s = Hooks { cb: &cb };
    assert!(xs.iter().all(cb));
    assert!(xs.iter().all(kit::far), "{}", 1);
    check!(x => cb, &cb);
    check!(Hooks { cb: cb });
    check!(match x { 1 => { [arm] } _ => h });
    xs.iter().map(kit::far::<u8>);
    check!(xs.iter().map(kit::far::<u8>));
    return cb;
}
fn last() -> fn(&u8) {
    cb
}
static TABLE: [fn(&u8); 1] = [cb];
const FIRST: fn(&u8) = cb;
fn arm(n: &u8) {}
`,
      'src/kit.rs': 'pub fn far(n: &u8) {}\n',
    });
    const at = (...lines: number[]) => lines.map((n) => `src/lib.rs:${n}`).sort();
    const callers = callersIn(r);
    expect(callers('cb')).toEqual({ exact: at(4, 5, 6, 7, 8, 10, 14, 15, 16, 18, 19, 23, 26, 28, 29), maybe: [] });
    // The body of the branch before is not a part of the next pattern.
    expect(callers('arm')).toEqual({ exact: at(20), maybe: [] });
    expect(callers('far')).toEqual({ exact: at(6, 11, 17, 21, 22), maybe: [] });
    expect(code(r, 'callers', 'far').lines).toContain('src/lib.rs:11 function go значением');
  });

  it('a variable with the name of a function is not the function, in a macro too', async () => {
    const r = await mapped('variables', {
      'src/lib.rs': `fn cb() {}
fn param(cb: u8) {
    let a = cb;
    let b = [&cb];
    assert_eq!(cb, 1);
}
fn local() {
    let cb = 1;
    assert_eq!(cb, 1);
    all.iter().map(|cb| [cb]);
}
fn names(h: Hooks) {
    assert_eq!(h.cb, 1);
    check!(cb = 1);
    check!(Hooks { cb: 1 });
    check!({ let cb = 1; [cb] });
    check!(xs.map(|cb| (cb, 1)));
    check!(xs.map(move |cb| (cb, 1)));
    check!(xs.map(|(n, cb)| (cb, 1)));
    check!(match h { Some(cb) => cb, cb => [cb] });
    check!(for cb in h { [cb] });
    check!(if let Some(cb) = h { [cb] });
    check!(fn f(cb: u8) { [cb] });
}
`,
    });
    expect(callersIn(r)('cb')).toEqual({ exact: [], maybe: [] });
  });

  it('a file of tests calls the crate of the project by the name of the project folder', async () => {
    const r = await mapped('my-crate', {
      'src/lib.rs': 'pub fn root_it() {}\n',
      // With one more function of this name the call is exact only when the name of the crate is known.
      'other/src/lib.rs': 'pub fn root_it() {}\n',
      'tests/api.rs': 'use my_crate::root_it as run;\nfn works() {\n    my_crate::root_it();\n    run();\n}\n',
    });
    const map = cm.readMap(mapFile(r));
    const { index } = require(path.join(CODEMAP, 'links.js'));
    // A path of Windows is looked at on every system.
    for (const at of [map.head.root, 'C:\\work\\my-crate', '/work/my-crate']) {
      const ix = index({ ...map, head: { ...map.head, root: at } });
      const own = ix.find('root_it').find((s: any) => s.file === 'src/lib.rs');
      const got = ix.callers(own).map((c: any) => `${c.file}:${c.line}${c.maybe ? ' maybe' : ''}`);
      expect(got.sort(), at).toEqual(['tests/api.rs:3', 'tests/api.rs:4']);
    }
  });

  it('Rust and JS do not call each other', async () => {
    const r = await mapped('two-languages', {
      'a.js': 'function target() {}\ntarget();\n',
      'src/lib.rs': 'fn other() {\n    target();\n}\n',
    });
    expect(code(r, 'callers', 'target', '--short').lines).toEqual(
      expect.arrayContaining(['a.js:2', 'показано 1 из 1']),
    );
  });

  it('code that is not finished and very deep code stay in the map', async () => {
    const r = await mapped('odd', {
      'src/lib.rs': 'fn before() {}\nfn broken( {\nfn after() { before(); }\n',
      'src/empty.rs': '',
      'src/deep.rs': `fn deep() { ${'m!('.repeat(400)}last(1)${')'.repeat(400)}; }\nfn last(n: i32) {}\n`,
    });
    const map = cm.readMap(mapFile(r));
    expect(map.head.skipped.failed).toEqual([]);
    expect(map.files.map((f: any) => f.file).sort()).toEqual(['src/deep.rs', 'src/empty.rs', 'src/lib.rs']);
    expect(code(r, 'find', 'before').status).toBe(0);
    expect(code(r, 'callers', 'last', '--short').lines).toContain('src/deep.rs:1');
  });
});

describe('maps made before Rust', { timeout: 120000 }, () => {
  it.each([7, 8, 9])('the CLI does not answer by a map of the rules %i', async (extract) => {
    const r = await mapped(`rules-${extract}`, { 'src/lib.rs': 'fn helper() {}\n' });
    expect(code(r, 'find', 'helper').status).toBe(0);
    const old = cm.readMap(mapFile(r));
    cm.writeMap(mapFile(r), { ...old, head: { ...old.head, extract } });
    expect(cm.readMap(mapFile(r))).toBeNull();
    const a = code(r, 'find', 'helper');
    expect(a.status, a.out).toBe(3);
    expect(a.err).toContain('старой версии');
  });

  it('the CLI does not answer by such a map, and the map process builds a new one', async () => {
    const r = await mapped('older', RUST);
    // What the version before wrote: no .rs records, the files are counted as a language without a parser.
    const old = cm.readMap(mapFile(r)) || { head: {}, files: [] };
    const { rs: _, ...grammars } = old.head.grammars;
    old.head = { ...old.head, extract: 7, grammars, other: [['src', '.rs', 3]] };
    old.files = old.files.filter((f: any) => !f.file.endsWith('.rs'));
    cm.writeMap(mapFile(r), old);
    const a = code(r, 'find', 'helper');
    expect(a.status, a.out).toBe(3);
    expect(a.err).toContain('старой версии');

    process.env.T840_PERIOD_MS = '50';
    const host = require(path.join(CODEMAP, 'host.js'));
    try {
      const m: any = await new Promise((res) => {
        host.watch(r, mapFile(r), res);
      });
      expect(m).toMatchObject({ type: 'map', how: 'rebuild' });
    } finally {
      delete process.env.T840_PERIOD_MS;
      await host.stop();
    }
    const now = cm.readMap(mapFile(r));
    expect(now.head.other).toEqual([]);
    expect(now.head.grammars.rs).toMatch(/^tree-sitter-rust \d/);
    expect(code(r, 'find', 'helper').out).toContain('function helper');
  });
});

describe('the parser files', () => {
  it('each one is the file of its package, by the sum in vendor.json, and has a licence', () => {
    const list = JSON.parse(fs.readFileSync(path.join(VENDOR, 'vendor.json'), 'utf8'));
    for (const f of list.files) {
      const sum = createHash('sha256')
        .update(fs.readFileSync(path.join(VENDOR, f.file)))
        .digest('hex');
      expect(sum, f.file).toBe(f.sha256);
      expect(list.packages[f.package].version, f.file).toBe(f.version);
    }
    const named = list.files.map((f: any) => f.file);
    for (const name of Object.keys(list.packages)) expect(named).toContain(`LICENSE-${name}`);
    expect(named).toContain('tree-sitter-rust.wasm');
    // Nothing lies there without a record.
    expect(new Set(fs.readdirSync(VENDOR))).toEqual(new Set([...named, 'vendor.json']));
  });
});
