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

/** Every declaration of a name with its own callers, so that one of two declarations without a caller is seen: { 'src/a.rs:1': ['src/lib.rs:9 maybe'] }. */
function calledFrom(root: string, name: string): Record<string, string[]> {
  const ix = require(path.join(CODEMAP, 'links.js')).index(cm.readMap(mapFile(root)));
  return Object.fromEntries(
    ix
      .find(name)
      .map((s: any) => [
        `${s.file}:${s.start}`,
        ix.callers(s).map((c: any) => `${c.file}:${c.line}${c.maybe ? ' maybe' : ''}`),
      ]),
  );
}
/** The command does not say that nobody calls it. */
const isCalled = (root: string, name: string) => {
  const a = code(root, 'callers', name);
  expect(a.status, a.out + a.err).toBe(0);
  expect(a.out, name).not.toContain('никто не вызывает');
  expect(a.out, name).not.toContain('всего 0');
};
/** The line of a sample with this mark at its end. */
const markIn = (text: string) => (mark: string) => text.split('\n').findIndex((l) => l.endsWith(`// ${mark}`)) + 1;

describe('Rust: a call that is there is not "nobody calls"', { timeout: 120000 }, () => {
  it('two modules for two systems: the call may be of both', async () => {
    const lib = `mod sys;
#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;
#[cfg(unix)]
use unix::{open, Loop};
#[cfg(windows)]
use windows::{open, Loop};
#[cfg(unix)]
use unix as imp;
#[cfg(windows)]
use windows as imp;
fn go() {
    open(); // open
    Loop::start(); // start
    imp::shut(); // shut
    sys::read(); // read
    sys::write_it(); // write
}
fn inside() {
    #[cfg(unix)]
    use unix::lone;
    #[cfg(windows)]
    use windows::lone;
    lone(); // lone
}
fn values() {
    all.map(open); // value
    check!(imp::shut(), all.map(open)); // macro
}
`;
    const side = `pub fn open() {}
pub struct Loop;
impl Loop {
    pub fn start() {}
}
pub fn shut() {}
pub fn read() {}
pub fn write_it() {}
pub fn lone() {}
`;
    const r = await mapped('systems', {
      'src/lib.rs': lib,
      'src/unix.rs': side,
      'src/windows.rs': side,
      'src/sys.rs': `#[cfg(unix)]
pub use crate::unix::*;
#[cfg(windows)]
pub use crate::windows::*;
#[cfg(unix)]
pub use crate::unix::write_it;
#[cfg(windows)]
pub use crate::windows::write_it;
`,
    });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    for (const [name, line, marks] of [
      ['open', 1, ['open', 'value', 'macro']],
      ['Loop.start', 4, ['start']],
      ['shut', 6, ['shut', 'macro']],
      ['read', 7, ['read']],
      ['write_it', 8, ['write']],
      ['lone', 9, ['lone']],
    ] as const) {
      expect(calledFrom(r, name), name).toEqual({
        [`src/unix.rs:${line}`]: at(...marks),
        [`src/windows.rs:${line}`]: at(...marks),
      });
      isCalled(r, name);
    }
  });

  it('a variant for one system that is here, in another crate, or behind a `*`', async () => {
    const lib = `mod fast;
mod slow;
#[cfg(feature = "fast")]
use fast::sum;
#[cfg(not(feature = "fast"))]
fn sum() {}
#[cfg(feature = "lot")]
use parking_lot::lock;
#[cfg(not(feature = "lot"))]
use fast::lock;
#[cfg(feature = "std")]
use std::mem::take;
#[cfg(not(feature = "std"))]
use core::mem::take;
#[cfg(feature = "fast")]
use fast::near;
use slow::*;
#[cfg(feature = "slow")]
fn here() {}
#[cfg(unix)]
use fast::only;
use fast::kit::{self, kit};
fn go() {
    sum(); // sum
    lock(); // lock
    take(); // take
    near(); // near
    here(); // here
    only(); // only
    kit(); // kit
    kit::tool(); // tool
}
#[cfg(unix)]
type Map = fast::Tree;
#[cfg(windows)]
type Map = other::Tree;
#[cfg(unix)]
mod imp {
    pub use crate::fast::deep;
}
#[cfg(windows)]
mod imp {
    pub use other::deep;
}
fn more() {
    Map::grow(); // grow
    imp::deep(); // deep
}
`;
    const fast = `pub fn sum() {}
pub fn lock() {}
pub fn take() {}
pub fn near() {}
pub fn only() {}
pub mod kit {
    pub fn kit() {}
    pub fn tool() {}
}
pub struct Tree;
impl Tree {
    pub fn grow() {}
}
pub fn deep() {}
`;
    const r = await mapped('one-side', {
      'src/lib.rs': lib,
      'src/fast.rs': fast,
      'src/slow.rs': 'pub fn near() {}\npub fn here() {}\n',
    });
    const at = (mark: string, maybe = ' maybe') => [`src/lib.rs:${markIn(lib)(mark)}${maybe}`];
    expect(calledFrom(r, 'sum')).toEqual({ 'src/lib.rs:6': at('sum'), 'src/fast.rs:1': at('sum') });
    expect(calledFrom(r, 'lock')).toEqual({ 'src/fast.rs:2': at('lock') });
    // Both variants are of the language.
    expect(calledFrom(r, 'take')).toEqual({ 'src/fast.rs:3': [] });
    expect(calledFrom(r, 'near')).toEqual({ 'src/fast.rs:4': at('near'), 'src/slow.rs:1': at('near') });
    expect(calledFrom(r, 'here')).toEqual({ 'src/lib.rs:19': at('here'), 'src/slow.rs:2': at('here') });
    expect(calledFrom(r, 'Tree.grow')).toEqual({ 'src/fast.rs:12': at('grow') });
    expect(calledFrom(r, 'deep')).toEqual({ 'src/fast.rs:14': at('deep') });
    // One variant only: on another system the name is not there or comes from elsewhere.
    expect(calledFrom(r, 'only')).toEqual({ 'src/fast.rs:5': at('only') });
    // A module and a function with one name: nothing to doubt.
    expect(calledFrom(r, 'kit.kit')).toEqual({ 'src/fast.rs:7': at('kit', '') });
    expect(calledFrom(r, 'kit.tool')).toEqual({ 'src/fast.rs:8': at('tool', '') });
  });

  it('`*` under #[cfg]: variants of any depth, and two of them in one module do not make the search endless', async () => {
    const lib = `mod loom;
mod near;
mod far;
#[cfg(unix)]
use near::*;
#[cfg(windows)]
use far::*;
fn go() {
    f(LIMIT); // const
    all.map(cb); // value
    check!(LIMIT); // macro
    crate::loom::thread::spawn(); // spawn
    loom::cell::Gone::make(); // no such type
}
`;
    const side = `pub mod thread {
    pub fn spawn() {}
}
pub mod cell {
    pub use crate::loom::cell::*;
}
`;
    const r = await mapped('stars', {
      'src/lib.rs': lib,
      'src/near.rs': 'pub const LIMIT: u8 = 1;\npub fn cb() {}\n',
      'src/far.rs': 'mod deep;\npub use deep::*;\n',
      'src/far/deep.rs': 'pub const LIMIT: u8 = 1;\npub fn cb() {}\n',
      'src/loom/mod.rs': `#[cfg(not(loom))]
mod std;
#[cfg(not(loom))]
pub use self::std::*;
#[cfg(loom)]
mod mocked;
#[cfg(loom)]
pub use self::mocked::*;
pub use loom::*;
`,
      'src/loom/std.rs': side,
      'src/loom/mocked.rs': side,
      'src/other.rs': 'struct Gone;\nimpl Gone {\n    fn make() {}\n}\n',
    });
    // The command has a time limit of its own, so an endless search is a failure and not a test that never ends.
    for (const name of ['spawn', 'make', 'LIMIT']) isCalled(r, name);
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    expect(calledFrom(r, 'spawn')).toEqual({ 'src/loom/mocked.rs:2': at('spawn'), 'src/loom/std.rs:2': at('spawn') });
    expect(calledFrom(r, 'LIMIT')).toEqual({
      'src/near.rs:1': at('const', 'macro'),
      'src/far/deep.rs:1': at('const', 'macro'),
    });
    expect(calledFrom(r, 'cb')).toEqual({ 'src/near.rs:2': at('value'), 'src/far/deep.rs:2': at('value') });
  });

  it('`use Kind::*` in a function brings only the variants of the enum: other names stay exact', async () => {
    const lib = `mod kit;
enum Kind { One }
impl Kind {
    fn low() {}
}
fn low() {}
fn go() {
    use Kind::*;
    low(); // bare
    kit::sub::far(); // path
}
`;
    const r = await mapped('enum-star', { 'src/lib.rs': lib, 'src/kit.rs': 'pub mod sub {\n    pub fn far() {}\n}\n' });
    expect(calledFrom(r, 'low')).toEqual({
      'src/lib.rs:4': [],
      'src/lib.rs:6': [`src/lib.rs:${markIn(lib)('bare')}`],
    });
    expect(calledFrom(r, 'far')).toEqual({ 'src/kit.rs:2': [`src/lib.rs:${markIn(lib)('path')}`] });
  });

  it('a variant whose path leads nowhere in the map: the name alone counts too', async () => {
    const lib = `mod kit;
mod tests;
#[cfg(test)]
use crate::made::spawn;
#[cfg(not(test))]
use crate::kit::spawn;
fn go() {
    spawn(); // spawn
}
`;
    const r = await mapped('lost-variant', {
      'src/lib.rs': lib,
      'src/kit.rs': 'pub fn spawn() {}\n',
      'src/tests.rs': 'pub fn spawn() {}\n',
    });
    const at = [`src/lib.rs:${markIn(lib)('spawn')} maybe`];
    expect(calledFrom(r, 'spawn')).toEqual({ 'src/kit.rs:1': at, 'src/tests.rs:1': at });
  });

  it('a variant under another name (`as`): a function, a type, a constant, a macro, in every place where it is used', async () => {
    const lib = `mod unix;
mod windows;
mod other;
#[cfg(unix)]
use unix::{open_impl as open, raise as lift, UnixLoop as Loop, UNIX_SEP as SEP};
#[cfg(windows)]
use windows::{open_impl as open, lower as lift, WinLoop as Loop, WIN_SEP as SEP};
#[cfg(unix)]
use crate::log_unix as log_it;
#[cfg(windows)]
use crate::log_win as log_it;
fn go() {
    open(); // open
    lift(); // lift
    Loop::start(); // start
    Loop { a: 1 }; // struct
    f(SEP); // const
    all.map(open); // value
    log_it!(1); // macro
    check!(open(), Loop { a: SEP }); // in macro
}
fn inside() {
    if x {
        #[cfg(unix)]
        use unix::raise as pull;
        #[cfg(windows)]
        use windows::lower as pull;
        pull(); // block
    }
}
mod tests {
    #[cfg(unix)]
    use super::unix::open_impl as run;
    #[cfg(windows)]
    use super::windows::open_impl as run;
    fn t() {
        run(); // tests
    }
}
`;
    const r = await mapped('renamed', {
      'src/lib.rs': lib,
      'src/unix.rs': `pub fn open_impl() {}
pub fn raise() {}
pub struct UnixLoop { a: u8 }
impl UnixLoop { pub fn start() {} }
pub const UNIX_SEP: u8 = 1;
#[macro_export]
macro_rules! log_unix { () => {} }
`,
      'src/windows.rs': `pub fn open_impl() {}
pub fn lower() {}
pub struct WinLoop { a: u8 }
impl WinLoop { pub fn start() {} }
pub const WIN_SEP: u8 = 1;
#[macro_export]
macro_rules! log_win { () => {} }
`,
      // It has the name written in the call, and it is not the one that is called.
      'src/other.rs': 'pub fn open() {}\nfn t() {\n    open();\n}\n',
    });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    const open = at('open', 'value', 'in macro', 'tests');
    expect(calledFrom(r, 'open_impl')).toEqual({ 'src/unix.rs:1': open, 'src/windows.rs:1': open });
    for (const [unix, win, line, marks] of [
      ['raise', 'lower', 2, ['lift', 'block']],
      ['UnixLoop', 'WinLoop', 3, ['struct', 'in macro']],
      ['UnixLoop.start', 'WinLoop.start', 4, ['start']],
      ['UNIX_SEP', 'WIN_SEP', 5, ['const', 'in macro']],
      ['log_unix', 'log_win', 7, ['macro']],
    ] as const) {
      expect(calledFrom(r, unix), unix).toEqual({ [`src/unix.rs:${line}`]: at(...marks) });
      expect(calledFrom(r, win), win).toEqual({ [`src/windows.rs:${line}`]: at(...marks) });
      isCalled(r, unix);
      isCalled(r, win);
    }
    isCalled(r, 'open_impl');
    expect(calledFrom(r, 'open')).toEqual({ 'src/other.rs:1': ['src/other.rs:3'] });
    // What `go` calls is told by the names of the declarations.
    expect(code(r, 'calls', 'go').out).toMatch(
      /src\/unix\.rs:1 function open_impl.*src\/windows\.rs:1 function open_impl/,
    );
  });

  it('a name under #[cfg] and `as` next to a `*`, a declaration, the language, another crate', async () => {
    const lib = `mod fast;
mod slow;
#[cfg(feature = "fast")]
use fast::run_fast as run;
use slow::*;
#[cfg(feature = "fast")]
use fast::sum_fast as sum;
#[cfg(not(feature = "fast"))]
fn sum() {}
#[cfg(feature = "std")]
use std::mem::swap as change;
#[cfg(not(feature = "std"))]
use fast::exchange as change;
#[cfg(feature = "lot")]
use parking_lot::Mutex as Lock;
#[cfg(not(feature = "lot"))]
use fast::Spin as Lock;
#[cfg(feature = "lot")]
use std::fs::File as Disk;
#[cfg(not(feature = "lot"))]
use fast::Mock as Disk;
fn go() {
    run(); // run
    sum(); // sum
    change(a, b); // change
    Lock { a: 1 }; // lock
    Disk::shout(); // shout
}
fn inside() {
    #[cfg(feature = "fast")]
    use fast::run_fast as local;
    #[cfg(not(feature = "fast"))]
    fn local() {}
    local(); // local
}
mod tests {
    use super::*;
    #[cfg(feature = "fast")]
    use super::fast::run_fast as near;
    #[cfg(not(feature = "fast"))]
    fn near() {}
    #[cfg(unix)]
    const LIMIT: u8 = 1;
    #[cfg(unix)]
    fn sum_up() {}
    fn t() {
        near(); // near
        f(LIMIT); // limit
        sum_up(); // both
    }
}
fn sum_up() {}
`;
    const r = await mapped('renamed-one-side', {
      'src/lib.rs': lib,
      'src/fast.rs': `pub fn run_fast() {}
pub fn sum_fast() {}
pub fn exchange() {}
pub struct Spin { a: u8 }
pub struct Mock;
pub trait Loud { fn shout(); }
impl Loud for Mock { fn shout() {} }
impl Loud for std::fs::File { fn shout() {} }
`,
      'src/slow.rs': 'pub fn run() {}\npub fn swap() {}\nconst LIMIT: u8 = 1;\n',
    });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    expect(calledFrom(r, 'run_fast')).toEqual({ 'src/fast.rs:1': at('run', 'local', 'near') });
    expect(calledFrom(r, 'run')).toEqual({ 'src/slow.rs:1': at('run') });
    expect(calledFrom(r, 'sum_fast')).toEqual({ 'src/fast.rs:2': at('sum') });
    expect(calledFrom(r, 'sum')).toEqual({ 'src/lib.rs:9': at('sum') });
    expect(calledFrom(r, 'local')).toEqual({ 'src/lib.rs:33': at('local') });
    expect(calledFrom(r, 'near')).toEqual({ 'src/lib.rs:41': at('near') });
    // On another system it may be the one behind the `*`, and that one is not pub.
    expect(calledFrom(r, 'LIMIT')).toEqual({ 'src/lib.rs:43': at('limit'), 'src/slow.rs:3': at('limit') });
    // On another system it is the one behind `use super::*`.
    expect(calledFrom(r, 'sum_up')).toEqual({ 'src/lib.rs:45': at('both'), 'src/lib.rs:52': at('both') });
    expect(calledFrom(r, 'exchange')).toEqual({ 'src/fast.rs:3': at('change') });
    // std::mem::swap is of the language.
    expect(calledFrom(r, 'swap')).toEqual({ 'src/slow.rs:2': [] });
    expect(calledFrom(r, 'Spin')).toEqual({ 'src/fast.rs:4': at('lock') });
    expect(calledFrom(r, 'Mock.shout')).toEqual({ 'src/fast.rs:7': at('shout') });
    expect(calledFrom(r, 'File.shout')).toEqual({ 'src/fast.rs:8': at('shout') });
    for (const name of ['run_fast', 'sum_fast', 'exchange', 'Spin', 'File.shout']) isCalled(r, name);
  });

  it('a variant under another name whose file is not where its module says: the name alone counts', async () => {
    const lib = `mod here;
#[cfg(unix)]
#[path = "u.rs"]
mod first;
#[cfg(windows)]
#[path = "w.rs"]
mod second;
#[cfg(unix)]
use first::{open_u as open, KitU as Kit, LIMIT_U as LIMIT, one_u as one, same};
#[cfg(windows)]
use second::{open_w as open, KitW as Kit, LIMIT_W as LIMIT};
#[cfg(windows)]
use here::{one_w as one, same};
pub use first::far_u as far;
fn go() {
    open(); // open
    Kit::make(); // make
    Kit { a: 1 }; // struct
    f(LIMIT); // const
    one(); // one
    same(); // same
    crate::far(); // far
}
`;
    const r = await mapped('renamed-lost', {
      'src/lib.rs': lib,
      'src/u.rs':
        'pub fn open_u() {}\npub struct KitU { a: u8 }\nimpl KitU { pub fn make() {} }\npub const LIMIT_U: u8 = 1;\npub fn one_u() {}\npub fn same() {}\npub fn far_u() {}\n',
      'src/w.rs':
        'pub fn open_w() {}\npub struct KitW { a: u8 }\nimpl KitW { pub fn make() {} }\npub const LIMIT_W: u8 = 1;\n',
      'src/here.rs': 'pub fn one_w() {}\npub fn same() {}\n',
    });
    const at = (mark: string) => [`src/lib.rs:${markIn(lib)(mark)} maybe`];
    for (const [first, second, line, mark] of [
      ['open_u', 'open_w', 1, 'open'],
      ['KitU', 'KitW', 2, 'struct'],
      ['LIMIT_U', 'LIMIT_W', 4, 'const'],
    ] as const) {
      expect(calledFrom(r, first), first).toEqual({ [`src/u.rs:${line}`]: at(mark) });
      expect(calledFrom(r, second), second).toEqual({ [`src/w.rs:${line}`]: at(mark) });
    }
    expect(calledFrom(r, 'make')).toEqual({ 'src/u.rs:3': at('make'), 'src/w.rs:3': at('make') });
    expect(calledFrom(r, 'one_u')).toEqual({ 'src/u.rs:5': at('one') });
    expect(calledFrom(r, 'one_w')).toEqual({ 'src/here.rs:1': at('one') });
    expect(calledFrom(r, 'same')).toEqual({ 'src/u.rs:6': at('same'), 'src/here.rs:2': at('same') });
    expect(calledFrom(r, 'far_u')).toEqual({ 'src/u.rs:7': at('far') });
  });

  it('one candidate is still "maybe" when another variant led nowhere, or when an attribute names it', async () => {
    const lib = `mod slow;
#[cfg(unix)]
use gone::fast as run;
use slow::*;
#[case(Kit::new())] // case
fn go() {
    run(); // run
    near(); // near
}
#[cfg(unix)]
use away::near;
`;
    const r = await mapped('one-candidate', {
      'src/lib.rs': lib,
      'src/slow.rs': 'pub fn run() {}\npub fn near() {}\n',
      'src/kit.rs': 'pub struct Kit;\nimpl Kit {\n    pub fn new() {}\n}\n',
    });
    const at = (mark: string) => [`src/lib.rs:${markIn(lib)(mark)} maybe`];
    expect(calledFrom(r, 'run')).toEqual({ 'src/slow.rs:1': at('run') });
    expect(calledFrom(r, 'near')).toEqual({ 'src/slow.rs:2': at('near') });
    expect(calledFrom(r, 'Kit.new')).toEqual({ 'src/kit.rs:3': at('case') });
  });

  it('`pub use a::deep as low`: a call by the new name in another file, with variants and in a chain of two', async () => {
    const lib = `mod a;
mod c;
mod sys;
pub use a::{deep as low, Board as Desk};
pub use crate::note as remark;
`;
    const user = `use crate::{low, sys::open, Desk};
fn go() {
    crate::low(); // path
    low(); // use
    all.map(low); // value
    crate::sys::lowest(); // chain
    Desk { a: 1 }; // struct
    crate::sys::open(); // variants
    open(); // variants by use
    crate::remark!(); // macro
}
`;
    const r = await mapped('renamed-again', {
      'src/lib.rs': lib,
      'src/a.rs': 'pub fn deep() {}\npub struct Board { a: u8 }\n#[macro_export]\nmacro_rules! note { () => {} }\n',
      'src/c.rs': user,
      'src/other.rs': 'pub fn low() {}\n',
      'src/sys/mod.rs': `mod unix;
mod windows;
pub use crate::low as lowest;
#[cfg(unix)]
pub use unix::open_unix as open;
#[cfg(windows)]
pub use windows::open_win as open;
`,
      'src/sys/unix.rs': 'pub fn open_unix() {}\n',
      'src/sys/windows.rs': 'pub fn open_win() {}\n',
    });
    const at = (...marks: string[]) => marks.map((m) => `src/c.rs:${markIn(user)(m)}`);
    // Without #[cfg] there is nothing to doubt.
    expect(calledFrom(r, 'deep')).toEqual({ 'src/a.rs:1': at('path', 'use', 'value', 'chain') });
    expect(calledFrom(r, 'Board')).toEqual({ 'src/a.rs:2': at('struct') });
    expect(calledFrom(r, 'low')).toEqual({ 'src/other.rs:1': [] });
    const both = at('variants', 'variants by use').map((x) => `${x} maybe`);
    expect(calledFrom(r, 'open_unix')).toEqual({ 'src/sys/unix.rs:1': both });
    expect(calledFrom(r, 'open_win')).toEqual({ 'src/sys/windows.rs:1': both });
    expect(calledFrom(r, 'note')).toEqual({ 'src/a.rs:4': at('macro').map((x) => `${x} maybe`) });
    for (const name of ['deep', 'Board', 'open_unix', 'open_win', 'note']) isCalled(r, name);
  });

  it('a path that starts with a name that has variants, and #[cfg] among other attributes and comments', async () => {
    const lib = `mod unix;
mod windows;
mod user;
mod rest;
#[cfg(unix)]
use unix as imp;
#[cfg(windows)]
use windows as imp;
pub use imp::{f, Kit};
#[cfg(unix)]
#[allow(unused_imports)]
use unix::g;
#[cfg(windows)]
// the same there
#[allow(unused_imports)]
use windows::g;
#[cfg(unix)]
#[allow(unused_imports)]
use unix::h;
use rest::*;
fn go() {
    f(); // here
    g(); // allowed
    h(); // or behind the star
}
`;
    const user = `fn go() {
    crate::f(); // path
    crate::Kit::new(); // type
}
`;
    const side = `pub fn f() {}
pub struct Kit;
impl Kit {
    pub fn new() {}
}
pub fn g() {}
pub fn h() {}
`;
    const r = await mapped('variants-first', {
      'src/lib.rs': lib,
      'src/user.rs': user,
      'src/unix.rs': side,
      'src/windows.rs': side,
      'src/rest.rs': 'pub fn h() {}\n',
      // It is not the one of the `use` lines.
      'src/other.rs': 'pub fn f() {}\npub fn g() {}\n',
    });
    const both = (line: number, where: string[]) => ({
      [`src/unix.rs:${line}`]: where,
      [`src/windows.rs:${line}`]: where,
    });
    const here = `src/lib.rs:${markIn(lib)('here')} maybe`;
    expect(calledFrom(r, 'f')).toEqual({
      ...both(1, [here, `src/user.rs:${markIn(user)('path')} maybe`]),
      'src/other.rs:1': [],
    });
    expect(calledFrom(r, 'Kit.new')).toEqual(both(4, [`src/user.rs:${markIn(user)('type')} maybe`]));
    expect(calledFrom(r, 'g')).toEqual({
      ...both(6, [`src/lib.rs:${markIn(lib)('allowed')} maybe`]),
      'src/other.rs:2': [],
    });
    const star = [`src/lib.rs:${markIn(lib)('or behind the star')} maybe`];
    expect(calledFrom(r, 'h')).toEqual({ 'src/unix.rs:7': star, 'src/windows.rs:7': [], 'src/rest.rs:1': star });
  });

  it('select!: what is after "=" in a branch is a call, what is before it is a variable', async () => {
    const lib = `fn step() {}
fn next() {}
fn go() {
    select! {
        got = all.map(step) => f(got), // argument
        next = step() => f(next), // call
        _ = f(next) => {} // next
    }
}
`;
    const r = await mapped('select', { 'src/lib.rs': lib });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)}`);
    expect(calledFrom(r, 'step')).toEqual({ 'src/lib.rs:1': at('argument', 'call') });
    expect(calledFrom(r, 'next')).toEqual({ 'src/lib.rs:2': at('next') });
  });

  it('a constant and a function by value declared twice keep the places of their use; in JS nothing changes', async () => {
    const lib = `mod both;
#[cfg(unix)]
const LIMIT: u8 = 1;
#[cfg(windows)]
const LIMIT: u8 = 2;
#[cfg(unix)]
fn cb() {}
#[cfg(windows)]
fn cb() {}
struct Kit;
impl Kit {
    #[cfg(unix)]
    const WIDTH: u8 = 1;
    #[cfg(windows)]
    const WIDTH: u8 = 2;
}
trait Size {
    const SIDE: u8;
}
impl Size for Kit {
    const SIDE: u8 = 1;
}
fn go<T: Size>() {
    let a = LIMIT; // const
    all.map(cb); // value
    check!(LIMIT); // macro
    b(Kit::WIDTH); // member
    c(both::DEPTH); // path
    d(T::SIDE); // side
}
`;
    const both = `#[cfg(unix)]
pub static DEPTH: u8 = 1;
#[cfg(windows)]
pub static DEPTH: u8 = 2;
`;
    const js = `const a = { cb() { return 1; } };
const b = { cb() { return 2; } };
if (x) { function twice() {} } else { function twice() {} }
list.map(twice);
`;
    const r = await mapped('twice', { 'src/lib.rs': lib, 'src/both.rs': both, 'a.js': js });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    expect(calledFrom(r, 'LIMIT')).toEqual({
      'src/lib.rs:3': at('const', 'macro'),
      'src/lib.rs:5': at('const', 'macro'),
    });
    expect(calledFrom(r, 'cb')).toMatchObject({ 'src/lib.rs:7': at('value'), 'src/lib.rs:9': at('value') });
    expect(calledFrom(r, 'Kit.WIDTH')).toEqual({ 'src/lib.rs:13': at('member'), 'src/lib.rs:15': at('member') });
    expect(calledFrom(r, 'DEPTH')).toEqual({ 'src/both.rs:2': at('path'), 'src/both.rs:4': at('path') });
    expect(calledFrom(r, 'SIDE')).toEqual({ 'src/lib.rs:18': at('side'), 'src/lib.rs:21': at('side') });
    for (const name of ['LIMIT', 'Kit.WIDTH', 'DEPTH', 'SIDE']) isCalled(r, name);
    expect(code(r, 'calls', 'go').out).toMatch(/lib\.rs:\d+ → .*function cb.* возможно/);
    // JS: a name by value with two declarations is most often a variable, it is not named.
    expect(calledFrom(r, 'twice')).toEqual({ 'a.js:3': [] });
  });

  it('a call in an attribute is found, the words of the attribute itself are not calls', async () => {
    const lib = `mod kit;
fn made() -> u8 { 1 }
fn read_it() {}
const EDGE: u8 = 1;
fn any() {}
fn not() {}
fn align() {}
fn rename() {}
#[case(made())] // case
#[case::named(kit::far(1), EDGE)] // named
#[case(k.reach())] // method
#[cfg_attr(feature = "x", case(made()))] // cfg_attr
#[cfg(any(unix, not(windows)))]
#[repr(align(8))]
fn t() {}
struct Args {
    #[arg(value_parser = read_it)] // field
    a: u8,
    #[serde(outer(inner = "b"))]
    b: u8,
}
#[bench(args = made())] // bench of a crate
#[test(made())] // test of a crate
#[key = read_it] // value
fn s() {}
made_by! {
    #[case(made())] // in macro
    #[cfg(any(unix, not(windows)))]
    fn u() {}
    #[cfg_attr(any(unix), case(made()))] // cfg_attr in macro
    #[key = read_it] // value in macro
    #[key = made()] // call in macro
    #[doc = any]
    fn v() {}
}
struct Kit;
impl Kit {
    fn reach(&self) {}
}
fn go() {
    assert!(cfg!(any(unix)));
    if cfg!(not(unix)) {}
}
`;
    const r = await mapped('attributes', {
      'src/lib.rs': lib,
      // A word of an attribute is not a function of another file.
      'src/kit.rs': 'pub fn far(n: u8) {}\npub fn outer() {}\n',
    });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    expect(calledFrom(r, 'made')).toEqual({
      'src/lib.rs:2': at(
        'case',
        'cfg_attr',
        'bench of a crate',
        'test of a crate',
        'in macro',
        'cfg_attr in macro',
        'call in macro',
      ),
    });
    expect(calledFrom(r, 'far')).toEqual({ 'src/kit.rs:1': at('named') });
    expect(calledFrom(r, 'EDGE')).toEqual({ 'src/lib.rs:4': at('named') });
    expect(Object.values(calledFrom(r, 'reach'))).toEqual([at('method')]);
    expect(calledFrom(r, 'read_it')).toEqual({ 'src/lib.rs:3': at('field', 'value', 'value in macro') });
    for (const name of ['made', 'far', 'EDGE', 'read_it']) isCalled(r, name);
    for (const name of ['any', 'not', 'align', 'rename', 'outer'])
      expect(Object.values(calledFrom(r, name)), name).toEqual([[]]);
  });

  it('methods of the project on types of the language: f32::limit(), Self::limit(), Duration::ticks()', async () => {
    const lib = `use std::time::Duration;
trait Float {
    const TOP: u8;
    fn limit() -> u8;
    fn go();
    fn max(self) -> u8;
}
impl Float for f32 {
    const TOP: u8 = 1;
    fn limit() -> u8 { 1 }
    fn go() {
        Self::limit(); // self
        a(Self::TOP); // self const
    }
    fn max(self) -> u8 { self.max() } // recursion or not
}
trait Ticks {
    fn ticks();
    fn fresh() {}
    fn read() {}
    fn new() {}
}
impl Ticks for String {}
impl Ticks for Duration {
    fn ticks() { Self::fresh(); } // default
}
fn f() {
    f32::limit(); // type
    <f32 as Float>::limit(); // trait
    assert_eq!(f32::limit(), 1); // macro
    all.map(f32::limit); // value
    a(f32::TOP); // const
    Duration::ticks(); // use
    std::time::Duration::ticks(); // path
}
struct Own;
impl Own {
    fn from() {}
    fn new() {}
}
fn new() {}
fn min() {}
fn foreign() {
    String::from("x");
    Vec::<u8>::new();
    u8::min(1, 2);
    std::mem::swap(a, b);
    String::new();
    String::read(); // of the trait
    f32::new(); // f32 has no new
    <String as Ticks>::new(); // the trait is named
    all.map(<f32 as Ticks>::new); // the trait is named by value
    <String as Default>::default();
}
fn default() {}
`;
    const r = await mapped('language', { 'src/lib.rs': lib, 'src/other.rs': 'pub fn swap() {}\n' });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)} maybe`);
    const limit = at('self', 'type', 'trait', 'macro', 'value');
    expect(calledFrom(r, 'limit')).toEqual({ 'src/lib.rs:4': limit, 'src/lib.rs:10': limit });
    expect(calledFrom(r, 'f32.TOP')).toEqual({ 'src/lib.rs:9': at('self const', 'const') });
    expect(calledFrom(r, 'Float.TOP')).toEqual({ 'src/lib.rs:3': at('self const', 'const') });
    expect(calledFrom(r, 'Duration.ticks')).toEqual({ 'src/lib.rs:25': at('use', 'path') });
    expect(calledFrom(r, 'Ticks.fresh')).toEqual({ 'src/lib.rs:19': at('default') });
    expect(calledFrom(r, 'Ticks.read')).toEqual({ 'src/lib.rs:20': at('of the trait') });
    for (const name of ['limit', 'TOP', 'ticks', 'fresh', 'Ticks.read']) isCalled(r, name);
    // f32 has its own max().
    expect(calledFrom(r, 'f32.max')).toEqual({ 'src/lib.rs:15': at('recursion or not') });
    // Functions of the language stay away from those of the project.
    for (const name of ['Own.from', 'Own.new', 'min', 'swap', 'default'])
      expect(Object.values(calledFrom(r, name)), name).toEqual([[]]);
    expect(calledFrom(r, 'new')).toEqual({
      'src/lib.rs:21': at('f32 has no new', 'the trait is named', 'the trait is named by value'),
      'src/lib.rs:39': [],
      'src/lib.rs:41': [],
    });
  });

  it('`use` inside mod tests { … } and inside a function', async () => {
    const lib = `mod kit;
pub mod prelude {
    pub use crate::kit::shown;
    pub use crate::kit::Deep as Low;
}
fn go() {
    prelude::shown(); // shown
    prelude::Low::dive(); // dive
}
fn starred() {
    use kit::*;
    all.map(by_star); // star in a function
}
mod tests {
    use super::kit::*;
    fn adds() {
        far(); // far
        all.map(by_value); // value
        assert_eq!(LIMIT, 1); // const
        Deep::dive(); // type
    }
    mod inner {
        use super::super::kit::twin;
        #[cfg(unix)]
        use crate::kit::pick;
        #[cfg(windows)]
        use crate::other::pick;
        fn t() {
            twin(); // twin
            pick(); // pick
        }
    }
}
`;
    const kit = `pub fn shown() {}
pub struct Deep;
impl Deep {
    pub fn dive() {}
}
pub fn far() {}
pub fn by_value() {}
pub fn by_star() {}
pub const LIMIT: u8 = 1;
pub fn twin() {}
pub fn pick() {}
`;
    const other = `pub fn shown() {}
pub fn far() {}
pub fn by_value() {}
pub fn by_star() {}
pub const LIMIT: u8 = 1;
pub fn twin() {}
pub fn pick() {}
`;
    const r = await mapped('inner-use', { 'src/lib.rs': lib, 'src/kit.rs': kit, 'src/other.rs': other });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)}`);
    // The namesakes of other.rs are not named: the `use` says which one it is.
    expect(calledFrom(r, 'shown')).toEqual({ 'src/kit.rs:1': at('shown'), 'src/other.rs:1': [] });
    expect(calledFrom(r, 'dive')).toEqual({ 'src/kit.rs:4': at('dive', 'type') });
    expect(calledFrom(r, 'far')).toEqual({ 'src/kit.rs:6': at('far'), 'src/other.rs:2': [] });
    expect(calledFrom(r, 'by_value')).toEqual({ 'src/kit.rs:7': at('value'), 'src/other.rs:3': [] });
    const starred = at('star in a function').map((x) => `${x} maybe`);
    expect(calledFrom(r, 'by_star')).toEqual({ 'src/kit.rs:8': starred, 'src/other.rs:4': [] });
    expect(calledFrom(r, 'LIMIT')).toEqual({ 'src/kit.rs:9': at('const'), 'src/other.rs:5': [] });
    expect(calledFrom(r, 'twin')).toEqual({ 'src/kit.rs:10': at('twin'), 'src/other.rs:6': [] });
    const pick = at('pick').map((x) => `${x} maybe`);
    expect(calledFrom(r, 'pick')).toEqual({ 'src/kit.rs:11': pick, 'src/other.rs:7': pick });
  });

  // One name on several levels, as the compiler reads it. A line says at its end whom it calls: `//= a` is the function (or Board::new) of a.rs,
  // b that of b.rs, own the one of the sample itself; `?` is "maybe". A line without it must not be named at all.
  it.each<[string, string, string?]>([
    [
      'the file, an inner module and the file again',
      `use a::f;
fn x() { f(); } //= a
mod tests {
    use crate::b::f;
    fn t() { f(); } //= b
}
fn y() { f(); } //= a
`,
    ],
    [
      'a star in an inner module',
      `use a::f;
mod tests {
    use crate::b::*;
    fn t() {
        f(); //= b
        h(f); //= b
        assert_eq!(f(), 1); //= b
    }
}
`,
    ],
    [
      'an inner module without a star does not see the names of the file: only a macro may give it them',
      `use a::f;
use b as kit;
mod tests {
    fn t() {
        f(); //= a?
        kit::f(); //= b?
    }
}
`,
    ],
    [
      'use super::*, also next to a star of a crate from outside and two modules up',
      `use a::f;
mod tests {
    use super::*;
    use gone::*;
    fn t() { f(); } //= a
}
mod outer {
    use crate::b::f;
    mod inner {
        use super::super::*;
        fn t() { f(); } //= a
    }
    mod near {
        use super::*;
        fn t() { f(); } //= b
    }
}
`,
    ],
    [
      'a function of the inner module itself',
      `pub use self::a::f;
mod tests {
    use super::*;
    fn f() {}
    fn t() {
        f(); //= own
        assert_eq!(f(), 1); //= own
    }
}
fn y() { f(); } //= a
`,
    ],
    [
      'a function inside a function',
      `use a::f;
fn x() {
    fn f() {}
    f(); //= own
}
fn y() { f(); } //= a
`,
    ],
    [
      'a function inside a block, next to a use line of the function',
      `fn x() {
    use b::f;
    {
        fn f() {}
        f(); //= own
    }
    f(); //= b
}
`,
    ],
    [
      'the names of a block are not seen after it',
      `fn f() {}
fn x() {
    {
        use b::f;
        f(); //= b
    }
    f(); //= own
}
fn y() {
    { use b::*; }
    f(); //= own? b?
    h(f); //= own? b?
    { use b::*; f(); } //= own? b?
}
mod tests {
    use crate::a::f;
    fn t() {
        { use crate::b::f; }
        f(); //= a
        { use crate::b::*; }
    }
}
`,
    ],
    [
      'a star in a function of an inner module is nearer than a function of the module',
      `mod tests {
    fn f() {}
    struct K;
    impl K {
        fn m() {
            { use crate::b::*; f(); } //= own? b?
            f(); //= own? b?
        }
    }
    fn t() {
        use crate::b::*;
        f(); //= own? b?
    }
    fn u() {
        use gone::*;
        f(); //= own?
    }
    fn v() {
        use crate::a::Board::*;
        f(); //= own
    }
    fn w() { f(); } //= own
}
`,
    ],
    [
      'a star in a function inside a function is nearer than a function of the outer one',
      `fn x() {
    fn f() {}
    fn y() {
        use b::*;
        f(); //= own? b?
    }
    fn z() {
        use gone::*;
        f(); //= own?
    }
    f(); //= own
}
`,
    ],
    [
      'a block gives its own meaning to the start of a path, and it is not seen after the block',
      `use a::f;
fn x() {
    {
        use b as a;
        a::f(); //= b
    }
    f(); //= a
    a::f(); //= a
}
`,
    ],
    [
      'a function of extern "C" in an inner module',
      `use a::f;
mod sys {
    use super::*;
    extern "C" {
        fn f();
    }
    fn t() { f(); } //= own
}
`,
    ],
    [
      'a star in a function',
      `use a::f;
fn x() {
    use b::*;
    f(); //= a? b?
}
fn y() { f(); } //= a
`,
    ],
    [
      'use super::* in a function of an inner module',
      `use a::f;
mod tests {
    use crate::b::f;
    fn t() {
        use super::*;
        f(); //= a
    }
    fn u() { f(); } //= b
}
`,
    ],
    [
      'a module inside a function does not see the names of the function',
      `use b::f;
fn x() {
    use a::f;
    mod m {
        use super::*;
        fn t() { f(); } //= b
    }
    f(); //= a
}
`,
    ],
    [
      'a function under #[cfg] inside a function: otherwise it is the one outside',
      `use a::f;
fn x() {
    #[cfg(unix)]
    fn f() {}
    f(); //= own? a?
}
`,
    ],
    [
      'a function under #[cfg] inside a function, and there is no other',
      `fn x() {
    #[cfg(unix)]
    fn f() {}
    f(); //= own
}
`,
    ],
    [
      'a use line under #[cfg] in a function that leads out of the map: otherwise it is the one outside',
      `use a::f;
fn x() {
    #[cfg(unix)]
    use std::z::f;
    f(); //= a?
}
fn y() {
    #[cfg(unix)]
    use gone::f;
    f(); //= a?
}
`,
    ],
    [
      'a use line of the language under #[cfg] next to a star',
      `#[cfg(unix)]
use std::z::f;
use a::*;
fn x() { f(); } //= a?
`,
    ],
    [
      'a function under #[cfg] in an inner module: otherwise it is the one of use super::*',
      `use a::f;
mod tests {
    use super::*;
    #[cfg(unix)]
    fn f() {}
    fn t() { f(); } //= own? a?
}
`,
    ],
    [
      'a star of what is not in the map: it may have the name',
      `use a::f;
fn x() {
    use gone::*;
    f(); //= a?
}
fn y() {
    use gone::Kind::*;
    f(); //= a
}
fn y2() {
    use std::cmp::*;
    f(); //= a?
}
fn z() {
    use b::kit::*;
    f(); //= a
}
mod tests {
    use gone::*;
    fn t() { f(); } //= a?
}
`,
    ],
    [
      'a struct with fields and a module do not hide a function, a tuple struct does',
      `use a::f;
fn x() {
    struct f { a: u8 }
    f(); //= a
}
fn y() {
    mod f { pub fn g() {} }
    f(); //= a
}
fn z() {
    struct f(u8);
    f(1); //= own
}
`,
    ],
    [
      'the path of a use line is read where the line is written',
      `use a::f;
mod tests {
    use super::*;
    use crate::b as a;
    fn t() {
        f(); //= a
        a::f(); //= b
    }
}
fn x() {
    use b as a;
    f(); //= a
    a::f(); //= b
}
`,
    ],
    [
      'a type by its path: of a star, of the function',
      `use a::Board;
mod star {
    use crate::b::*;
    fn t() { Board::new(); } //= b
}
fn y() { Board::new(); } //= a
fn x() {
    struct Board;
    impl Board { fn new() {} }
    Board::new(); //= own
}
`,
      'new',
    ],
    [
      'a type of the inner module itself',
      `use a::Board;
mod tests {
    struct Board;
    impl Board { fn new() {} }
    fn t() { Board::new(); } //= own
}
fn y() { Board::new(); } //= a
`,
      'new',
    ],
    [
      'a module with the name that a use line of the file gives',
      `use b as kit;
mod tests {
    mod kit { pub fn f() {} }
    fn t() { kit::f(); } //= own
}
fn y() { kit::f(); } //= b
fn z() {
    mod kit { pub fn f() {} }
    kit::f(); //= own
}
`,
    ],
    [
      'a struct with fields of the inner module itself',
      `use a::Board;
mod tests {
    use super::*;
    struct Board { x: u8 }
    fn t() { Board { x: 1 }; } //= own
}
`,
      'Board',
    ],
    [
      'extern "C" under #[cfg] inside a function: otherwise it is the one outside',
      `use a::f;
fn x() {
    #[cfg(unix)]
    extern "C" { fn f(); }
    f(); //= own? a?
}
`,
    ],
    [
      'a function under #[cfg] next to a star of what is not in the map',
      `fn x() {
    use gone::*;
    #[cfg(unix)]
    fn f() {}
    f(); //= own?
}
`,
    ],
  ])('one name on several levels: %s', async (title, text, name = 'f') => {
    const lib = `mod a;\nmod b;\n${text}`;
    const side =
      'pub fn f() {}\npub struct Board;\nimpl Board {\n    pub fn new() {}\n}\npub mod kit {\n    pub fn other() {}\n}\n';
    const r = await mapped(`levels ${title.replace(/\W+/g, ' ').trim()}`, {
      'src/lib.rs': lib,
      'src/a.rs': side,
      'src/b.rs': side,
    });
    const want: Record<string, string[]> = { a: [], b: [], own: [] };
    lib.split('\n').forEach((l, i) => {
      for (const who of l.split(' //= ')[1]?.split(' ') || [])
        want[who.replace('?', '')].push(`src/lib.rs:${i + 1}${who.endsWith('?') ? ' maybe' : ''}`);
    });
    const got = Object.entries(calledFrom(r, name));
    // The exact ones go first there.
    const of = (file: string) =>
      got
        .filter(([at]) => at.startsWith(file))
        .flatMap(([, from]) => from)
        .sort();
    const sorted = Object.fromEntries(Object.entries(want).map(([who, from]) => [who, from.sort()]));
    expect({ a: of('src/a.rs'), b: of('src/b.rs'), own: of('src/lib.rs') }).toEqual(sorted);
  });

  // Where a name may come more ways than one, all that may be meant are "maybe", and none of them is one nobody calls.
  // A line says at its end in what files the declarations lie that it names, and `?` is "maybe". Of several in one file each has its line: main:2.
  it.each<[string, string, Record<string, string>]>([
    [
      'a name that is not pub, behind a star in a function',
      'helper',
      {
        main: `mod win;
fn helper() {}
fn main() {
    use win::*;
    helper(); //= main? win?
    open();
}
`,
        win: `fn helper() {}
pub fn open() { helper(); } //= win
`,
      },
    ],
    [
      'a name that is not pub, behind a star of the file',
      'helper',
      {
        main: `mod win;
use win::*;
fn main() { helper(); } //= win?
mod own {
    use crate::win::*;
    fn helper() {}
    fn t() { helper(); } //= main
}
`,
        win: 'fn helper() {}\n',
      },
    ],
    [
      'a name that is not pub, and behind it a star with one that is',
      'f',
      {
        main: `mod a;
mod c;
use a::*;
fn main() { f(); } //= a? c?
`,
        a: `pub use crate::c::*;
fn f() {}
fn t() { f(); } //= a
`,
        c: 'pub fn f() {}\n',
      },
    ],
    [
      'pub(super) and pub(crate) behind a star are seen from where they say',
      'f',
      {
        main: `mod a;
use a::*;
fn main() { f(); } //= main
mod own {
    pub(super) fn f() {}
    pub mod deep {
        use super::*;
        fn t() { f(); } //= main
    }
}
use own::*;
`,
        a: 'pub fn other() {}\n',
      },
    ],
    [
      'a star of a function under #[cfg]',
      'open',
      {
        main: `mod win;
fn open() {}
fn main() {
    #[cfg(windows)]
    use win::*;
    open(); //= main? win?
}
`,
        win: 'pub fn open() {}\n',
      },
    ],
    [
      'a star under #[cfg] of a function in mod tests',
      'open',
      {
        lib: `mod win;
fn open() {}
mod tests {
    use super::*;
    fn t() {
        #[cfg(windows)]
        use crate::win::*;
        open(); //= lib? win?
        h(open); //= lib? win?
        assert_eq!(open(), 1); //= lib? win?
    }
}
`,
        win: 'pub fn open() {}\n',
      },
    ],
    [
      'a star of the file under #[cfg]',
      'open',
      {
        main: `mod win;
#[cfg(windows)]
use win::*;
fn main() { open(); } //= win?
`,
        win: 'pub fn open() {}\n',
      },
    ],
    [
      'a function under #[cfg] behind a star',
      'open',
      {
        main: `mod sys;
fn open() {}
fn main() {
    use sys::*;
    open(); //= main? sys?
}
mod tests {
    use crate::sys::*;
    fn t() { open(); } //= sys?
}
`,
        sys: '#[cfg(windows)]\npub fn open() {}\n',
      },
    ],
    [
      'a pub use under #[cfg] behind a star',
      'open',
      {
        main: `mod sys;
mod win;
fn open() {}
fn main() {
    use sys::*;
    open(); //= main? win?
}
`,
        sys: '#[cfg(windows)]\npub use crate::win::open;\n',
        win: 'pub fn open() {}\n',
      },
    ],
    [
      'a constant of a function under #[cfg]',
      'LIMIT',
      {
        main: `const LIMIT: usize = 10;
fn main() {
    #[cfg(windows)]
    const LIMIT: usize = 5;
    go(LIMIT); //= main?
}
fn both() {
    #[cfg(windows)]
    static LIMIT: usize = 5;
    #[cfg(unix)]
    static LIMIT: usize = 6;
    { assert_eq!(LIMIT, 1); } //= main?
}
fn always() {
    const LIMIT: usize = 5;
    go(LIMIT);
}
fn read() { go(LIMIT); } //= main
`,
      },
    ],
    [
      'after a block with a star, in a function with one more star',
      'f',
      {
        main: `mod a;
mod b;
fn f() {}
fn go() {
    use b::*;
    {
        use a::*;
        f(); //= main? a?
    }
    f(); //= main? a?
}
fn y() { f(); } //= main
`,
        a: 'pub fn f() {}\n',
        b: 'pub fn z() {}\n',
      },
    ],
    [
      'a constant of the function around an inner one',
      'LIMIT',
      {
        main: `const LIMIT: usize = 10;
fn main() {
    const LIMIT: usize = 5;
    fn inner() { go(LIMIT); } //= main?
    fn own() {
        const LIMIT: usize = 6;
        go(LIMIT);
    }
    go(LIMIT);
}
`,
      },
    ],
    [
      'a star in the block of a constant',
      'f',
      {
        main: `mod a;
fn f() {}
const X: u8 = {
    use a::*;
    f() //= main? a?
};
fn go() {
    const Y: u8 = { use a::*; f() }; //= main? a?
}
fn y() { f(); } //= main
`,
        a: 'pub fn f() {}\n',
      },
    ],
    [
      'use super::* of a file of its own sees all names of the module above',
      'f',
      {
        lib: `mod tests;
fn f() {}
fn y() { f(); } //= lib
`,
        tests: `use super::*;
fn t() {
    f(); //= lib
    assert_eq!(f(), 1); //= lib
}
fn again() {
    use super::*;
    f(); //= lib?
}
`,
      },
    ],
    [
      'a macro under #[cfg] next to a star that brings one too',
      'mk',
      {
        main: `mod b;
#[cfg(unix)]
macro_rules! mk { () => {} }
use b::*;
fn main() { mk!(); } //= main? b?
`,
        b: 'macro_rules! mk { () => {} }\npub(crate) use mk;\n',
      },
    ],
    [
      'a type that comes from outside: by a star, by a use line under #[cfg]',
      'grow',
      {
        main: `mod kit;
#[cfg(unix)]
use gone::Tree;
fn main() { Tree::grow(); } //= kit?
`,
        lib: `mod kit;
fn x() {
    use gone::*;
    Tree::grow(); //= kit?
}
`,
        kit: 'pub struct Tree;\nimpl Tree { pub fn grow() {} }\n',
      },
    ],
    [
      'a variable under #[cfg]',
      'path',
      {
        main: `fn path() -> u32 { 1 }
fn main() {
    #[cfg(windows)]
    let path = 5;
    #[cfg(not(windows))]
    let path = 6;
    go(path); //= main?
    println!("{}", path); //= main?
    go(Foo { path }); //= main?
    { go(path); } //= main?
    fn inner() { go(path); } //= main
}
fn pair() {
    #[cfg(windows)]
    let (size, path) = two();
    go(path); //= main?
}
fn one() {
    #[cfg(windows)]
    let path = || 5;
    path(); //= main?
}
fn always() {
    let path = 5;
    #[cfg(windows)]
    let path = 6;
    go(path);
}
fn given(path: u32) {
    #[cfg(windows)]
    let path = 6;
    go(path);
}
mod tests {
    use super::*;
    fn t() {
        #[cfg(windows)]
        let path = 5;
        assert_eq!(read(path), 1); //= main?
    }
}
fn no() { go(path); } //= main
`,
      },
    ],
    [
      'a parameter under #[cfg]',
      'path',
      {
        main: `fn path() -> u32 { 1 }
fn some(#[cfg(windows)] path: u32) { go(path); } //= main?
fn given(#[allow(unused)] path: u32) { go(path); }
`,
      },
    ],
    [
      'a variable under #[cfg] in the text of a macro',
      'path',
      {
        main: `fn path() -> u32 { 1 }
run! {
    #[cfg(windows)]
    #[allow(unused)]
    let path = 5;
    go(path); //= main?
}
run! {
    #[allow(unused)]
    let path = 5;
    go(path);
}
run! {
    fn some(#[cfg(windows)] path: u32) { go(path); } //= main?
    fn given(path: u32) { go(path); }
}
`,
      },
    ],
    [
      'a use line of a function, and a function under #[cfg] in a block of it',
      'open',
      {
        main: `mod b;
fn main() {
    use b::open;
    {
        #[cfg(windows)]
        fn open() {}
        open(); //= main? b?
    }
    open(); //= b
}
`,
        b: 'pub fn open() {}\n',
      },
    ],
    [
      'a use line of what is not in the map, and a function under #[cfg] in a block',
      'open',
      {
        main: `fn main() {
    use gone::open;
    {
        #[cfg(windows)]
        fn open() {}
        open(); //= main?
    }
}
`,
      },
    ],
    [
      'a star in an inner function, and a function in another block',
      'helper',
      {
        main: `mod b;
fn helper() {}
fn main() {
    {
        fn helper() {}
        helper(); //= main:5
    }
    fn inner() {
        use b::*;
        helper(); //= main:2? main:5?
        other();
    }
    struct T;
    impl T {
        fn go() { use b::*; helper(); } //= main:2? main:5?
    }
    fn plain() { helper(); } //= main:2
    helper(); //= main:2
}
`,
        b: 'pub fn other() {}\n',
      },
    ],
    [
      'a star in an inner function, a use line in the block around it and a function around both',
      'f',
      {
        main: `mod b;
mod c;
fn main() {
    fn f() {}
    {
        use c::f;
        fn inner() {
            use b::*;
            f(); //= main? c?
        }
        f(); //= c
    }
    f(); //= main
}
`,
        b: 'pub fn other() {}\n',
        c: 'pub fn f() {}\n',
      },
    ],
    [
      'a function under #[cfg] in an inner function, and one in another block',
      'helper',
      {
        main: `fn helper() {}
fn main() {
    { fn helper() {} }
    fn inner() {
        #[cfg(windows)]
        fn helper() {}
        helper(); //= main:1? main:3? main:6?
    }
}
`,
      },
    ],
    [
      'a module inside a function, and a function in a block there',
      'f',
      {
        main: `fn main() {
    mod kit {
        pub fn f() {}
        pub fn go() {
            { fn f() {} }
            f(); //= main:3? main:5?
        }
    }
}
`,
      },
    ],
    [
      'a star in a method: a method of the same type is not called without a receiver',
      'helper',
      {
        main: `mod b;
fn helper() {}
impl T {
    fn helper() {}
    fn go() { use b::*; helper(); } //= main:2
}
`,
        b: 'pub fn other() {}\n',
      },
    ],
    [
      'the value of an attribute',
      'made',
      {
        main: `#[inner = made()] //= main?
fn a() {}
#[inner = wrap(made())] //= main?
fn b() {}
#[inner = made] //= main?
fn c() {}
fn made() {}
fn d() { made(); } //= main
`,
      },
    ],
    [
      'a file that is being written, with a #[cfg] and brackets not closed',
      'other',
      {
        main: `use b::other;
#[cfg(unix)]
mod sys;
pub fn fill() {
    other(); //= b
    part();
pub fn part() {
`,
        b: 'pub fn other() {}\n',
      },
    ],
    [
      'a star of an enum: a variant may have the name of a struct',
      'Circle',
      {
        main: `struct Circle(u32);
enum Shape { Circle(Circle), Dot }
fn wrap(c: Circle) -> Shape {
    use Shape::*;
    Circle(c) //= main?
}
fn plain() { Circle(1); } //= main
`,
      },
    ],
    [
      'a star of an enum: a variant may have the name of a constant, by value too',
      'DOT',
      {
        main: `mod e;
const DOT: u32 = 7;
fn by() { use e::Shape::*; take(DOT); } //= main?
fn far() { use e::*; take(DOT); } //= main?
fn plain() { take(DOT); } //= main
`,
        e: 'pub enum Shape { DOT, LINE }\npub use Shape::*;\n',
      },
    ],
    [
      'one variant behind a star of a file',
      'DOT',
      {
        main: `mod e;
const DOT: u32 = 7;
fn far() { use e::*; take(DOT); } //= main?
`,
        e: 'pub enum Shape { DOT, LINE }\npub use Shape::DOT;\n',
      },
    ],
    [
      'a star of the language',
      'max',
      {
        main: `fn max(a: u8, b: u8) {}
fn a() { use std::cmp::*; max(1, 2); } //= main?
fn b() {
    #[cfg(windows)]
    use core::cmp::*;
    max(1, 2); //= main?
}
fn c() { max(1, 2); } //= main
fn d() { use std::cmp::*; self::max(1, 2); } //= main
`,
      },
    ],
    [
      'a star of a module that gives names of the language',
      'swap',
      {
        main: `mod a;
mod b;
fn swap() {}
fn x() { use a::*; swap(); } //= main?
fn y() { use b::*; swap(); } //= main?
fn z() { use a::kit::*; swap(); } //= main
`,
        a: 'pub use std::mem::*;\npub mod kit {}\n',
        b: 'pub use std::mem::swap;\n',
      },
    ],
    [
      'a private `use` of the language in the module above is seen from inside',
      'swap',
      {
        main: `use std::mem::swap;
mod t {
    fn swap() {}
    fn go() { use super::*; swap(); }
}
`,
      },
    ],
    [
      'a `use` of the language hides what a star brings',
      'id',
      {
        main: `mod a;
pub use a::*;
pub use std::process::id;
mod t {
    fn go() { use super::id; id(); } //= a?
}
`,
        a: 'pub fn id() {}\n',
      },
    ],
    [
      'a function under #[cfg], and otherwise a name of the language',
      'id',
      {
        main: `use std::process::id;
fn go() {
    #[cfg(windows)]
    fn id() {}
    id(); //= main?
}
`,
      },
    ],
    [
      'a declaration under #[cfg] next to a star of the language',
      'max',
      {
        main: `use std::cmp::*;
#[cfg(windows)]
fn max() {}
fn go() { max(); } //= main?
`,
      },
    ],
    [
      'a type under another name in a function',
      'make',
      {
        main: `struct B;
impl B { fn make() {} }
fn go() {
    type B = C;
    B::make(); //= main:9
}
struct C;
impl C {
    fn make() {}
}
`,
      },
    ],
    [
      'a type under another name in a function, under #[cfg]',
      'make',
      {
        main: `mod b;
mod c;
use b::B;
fn go() {
    #[cfg(windows)]
    type B = c::C;
    B::make(); //= b? c?
}
`,
        b: 'pub struct B;\nimpl B { pub fn make() {} }\n',
        c: 'pub struct C;\nimpl C { pub fn make() {} }\n',
      },
    ],
    [
      'a type under another name in a function: the other name is of the language there',
      'make',
      {
        main: `struct File;
impl File { fn make() {} }
fn go() {
    use std::fs::File;
    type F = File;
    F::make(); //= main?
}
`,
      },
    ],
    [
      'a type under another name in a function, of the function around',
      'make',
      {
        main: `struct C;
impl C { fn make() {} }
fn go() {
    fn low() {
        type B = C;
        B::make(); //= main:2? main:11?
    }
    struct C;
    impl C {
        //
        fn make() {}
    }
}
`,
      },
    ],
    [
      'a type of the language under another name behind a star',
      'make',
      {
        main: `mod a;
mod c;
use c::*;
fn go() { use a::*; Desk::make(); } //= c?
`,
        a: 'use std::path::PathBuf;\npub type Desk = PathBuf;\n',
        c: 'pub struct Desk;\nimpl Desk { pub fn make() {} }\n',
      },
    ],
    [
      '#[cfg] in a pattern: the variable may be not there',
      'path',
      {
        main: `struct S { #[cfg(windows)] path: u8, other: u8 }
fn path() {}
fn a(s: S) {
    let S { #[cfg(windows)] path, .. } = s;
    path(); //= main?
    by(path); //= main?
}
fn b(s: S) { match s { S { #[cfg(windows)] path, .. } => path() } } //= main?
fn c(s: S) { if let S { #[cfg(windows)] path, .. } = s { path(); } } //= main?
fn d(l: L) { for S { #[cfg(windows)] path, .. } in l { path(); } } //= main?
fn e(S { #[cfg(windows)] path, .. }: S) { path(); } //= main?
fn f() { let g = |#[cfg(windows)] path: F| path(); } //= main?
fn g() { path(); } //= main
fn h(s: S) { let S { #[cfg(windows)] other, path } = s; path(); }
fn i() { let g = |#[cfg(windows)] other: u8, path: F| path(); }
fn j(s: S) { let S { #[allow(unused)] path, .. } = s; path(); }
`,
      },
    ],
    [
      '#[cfg] in a pattern in the text of a macro',
      'path',
      {
        main: `struct S { #[cfg(windows)] path: u8, other: u8 }
fn path() {}
fn a(s: S) {
    run! {
        let S { #[cfg(windows)] path, .. } = s;
        by(path); //= main?
    }
}
fn b(s: S) { run! { match s { S { #[cfg(windows)] path, .. } => by(path) } } } //= main?
fn c() { run! { |#[cfg(windows)] path: F| by(path) } } //= main?
run! {
    fn d(S { #[cfg(windows)] path, .. }: S) { by(path) } //= main?
    fn e(S { path, .. }: S) { by(path) }
}
`,
      },
    ],
    [
      '#[cfg] in a pattern: what is after it stays in the map',
      'after',
      {
        main: `struct S { #[cfg(windows)] path: u8, other: u8 }
fn a(s: S) {
    if let S { #[cfg(windows)] path, .. } = s { after(); } //= main
    after(); //= main
}
fn after() {}
`,
      },
    ],
    [
      'a variable outside and a star in a block inside',
      'f',
      {
        main: `mod a;
fn f() {}
fn main() {
    let f = || 1;
    {
        use a::*;
        f(); //= a? main?
        by(f); //= a? main?
    }
}
`,
        a: 'pub fn f() {}\n',
      },
    ],
    [
      'a star of the module above under #[cfg]',
      'f',
      {
        main: `mod a;
mod b;
use a::f;
mod t {
    #[cfg(unix)]
    use super::*;
    #[cfg(not(unix))]
    use crate::b::*;
    fn go() { f(); } //= a? b?
}
`,
        a: 'pub fn f() {}\n',
        b: 'pub fn f() {}\n',
      },
    ],
    [
      'behind a star: pub(crate) is seen',
      'f',
      {
        main: `mod a;
use a::*;
fn go() { f(); } //= a
`,
        a: 'pub(crate) fn f() {}\n',
      },
    ],
    [
      'a `use` in the block of a constant is not of the file',
      'f',
      {
        main: `mod a;
mod b;
use b::*;
const _: () = { use a::f; };
fn go() { f(); } //= b
`,
        a: 'pub fn f() {}\n',
        b: 'pub fn f() {}\n',
      },
    ],
    [
      'behind a star of a file, next to one of what is not in the map: a `use` that is not pub',
      'f',
      {
        main: `mod a;
mod d;
use a::*;
use gone::*;
fn go() { f(); } //= d?
`,
        a: 'use crate::d::f;\n',
        d: 'pub fn f() {}\n',
      },
    ],
    [
      'behind a star of a file, next to one of what is not in the map: another name of a type that is not pub',
      'make',
      {
        main: `mod a;
use a::*;
use gone::*;
fn go() { B::make(); } //= a?
`,
        a: 'type B = D;\npub struct D;\nimpl D { pub fn make() {} }\n',
      },
    ],
    [
      'behind a star of a file, next to one of what is not in the map: a module that is not pub',
      'f',
      {
        main: `mod a;
use a::*;
use gone::*;
fn go() { kit::f(); } //= a?
`,
        a: 'mod kit { pub fn f() {} }\n',
      },
    ],
    [
      'behind a star of a file, next to one of what is not in the map: a module of its own file',
      'f',
      {
        main: `mod a;
use a::*;
use gone::*;
fn go() { low::f(); } //= a/low?
`,
        a: 'mod low;\n',
        'a/low': 'pub fn f() {}\n',
      },
    ],
    [
      'a star of the language and a type that is not brought here',
      'make',
      {
        main: `mod c;
use std::path::*;
fn go() { PathBuf::make(); } //= c?
`,
        c: 'pub struct PathBuf;\nimpl PathBuf { pub fn make() {} }\n',
      },
    ],
    [
      'a star of the language in another module of the file does not matter',
      'make',
      {
        main: `run! { struct Board; }
impl Board {
    fn make() {}
    fn go() { Board::make(); } //= main
}
mod sys {
    use std::path::*;
}
`,
      },
    ],
    [
      'a star of an enum: a path does not start with a variant',
      'make',
      {
        main: `struct Board;
impl Board { fn make() {} }
enum Kind { One }
fn go() { use Kind::*; Board::make(); } //= main
`,
      },
    ],
    [
      'a variant of an enum under another name and under #[cfg]',
      'DOT',
      {
        main: `mod a;
mod e;
use a::*;
#[cfg(windows)]
use e::Shape::LINE as DOT;
fn go() { take(DOT); } //= a?
`,
        a: 'pub const DOT: u32 = 7;\n',
        e: 'pub enum Shape { LINE }\n',
      },
    ],
  ])('not sure: %s', async (title, name, texts) => {
    const files = Object.fromEntries(Object.entries(texts).map(([file, text]) => [`src/${file}.rs`, text]));
    const r = await mapped(`unsure ${title.replace(/\W+/g, ' ').trim()}`, files);
    const got: Record<string, string[]> = {};
    const all = Object.entries(calledFrom(r, name)).map(([at, from]) => ({
      file: at.slice('src/'.length, at.indexOf('.rs:')),
      line: at.split(':')[1],
      from: from.sort(),
    }));
    for (const { file, line, from } of all)
      got[all.filter((x) => x.file === file).length > 1 ? `${file}:${line}` : file] = from;
    const want: Record<string, string[]> = Object.fromEntries(Object.keys(got).map((file) => [file, []]));
    for (const [file, text] of Object.entries(files)) {
      text.split('\n').forEach((l, i) => {
        for (const who of l.split(' //= ')[1]?.split(' ') || [])
          want[who.replace('?', '')].push(`${file}:${i + 1}${who.endsWith('?') ? ' maybe' : ''}`);
      });
    }
    for (const from of Object.values(want)) from.sort();
    expect(got).toEqual(want);
  });

  it('a name of the language does not turn into one of the project behind use super::*', async () => {
    const lib = `use std::mem::swap;
mod tests {
    use super::*;
    use gone::*;
    fn t() { swap(a, b); }
    fn u() {
        use super::*;
        swap(a, b);
    }
}
fn v() {
    use gone::Kind::*;
    swap(a, b);
}
`;
    const r = await mapped('levels-std', { 'src/lib.rs': lib, 'src/z.rs': 'pub fn swap() {}\n' });
    expect(calledFrom(r, 'swap')).toEqual({ 'src/z.rs:1': [] });
  });

  it('a function inside a block is not the one after the block', async () => {
    const lib = `fn f() {}
fn x() {
    {
        fn f() {}
        f(); // inside
    }
    f(); // after
}
`;
    const r = await mapped('levels-blocks', { 'src/lib.rs': lib });
    const at = (mark: string) => [`src/lib.rs:${markIn(lib)(mark)}`];
    expect(calledFrom(r, 'f')).toEqual({ 'src/lib.rs:1': at('after'), 'src/lib.rs:4': at('inside') });
  });

  it('a module and a function of one name: use decode::decode', async () => {
    const lib = `mod decode;
use decode::decode;
fn x() {
    decode(); // call
    decode::other(); // path
}
`;
    const r = await mapped('same-name', {
      'src/lib.rs': lib,
      'src/decode.rs': 'pub fn decode() {}\npub fn other() {}\n',
    });
    const at = (mark: string) => [`src/lib.rs:${markIn(lib)(mark)}`];
    expect(calledFrom(r, 'decode')).toEqual({ 'src/decode.rs:1': at('call') });
    expect(calledFrom(r, 'other')).toEqual({ 'src/decode.rs:2': at('path') });
  });

  it('a macro of the file under #[cfg] and one of the same name by `use` otherwise', async () => {
    const lib = `mod b;
#[cfg(unix)]
macro_rules! mk { () => {} }
#[cfg(not(unix))]
use b::mk;
#[cfg(unix)]
macro_rules! own { () => {} }
#[cfg(unix)]
pub(crate) use own;
use b::*;
fn go() {
    mk!(); // mk
    own!(); // own
}
`;
    const r = await mapped('macro-variants', {
      'src/lib.rs': lib,
      'src/b.rs': 'macro_rules! mk { () => {} }\npub(crate) use mk;\n',
      'src/c.rs': 'macro_rules! own { () => {} }\nfn go() { own!(); }\n',
    });
    const at = (mark: string) => `src/lib.rs:${markIn(lib)(mark)}`;
    const both = [`${at('mk')} maybe`];
    expect(calledFrom(r, 'mk')).toEqual({ 'src/lib.rs:3': both, 'src/b.rs:1': both });
    expect(Object.values(calledFrom(r, 'own'))[0]).toContain(`${at('own')} maybe`);
  });

  it('a macro of the file itself with `pub(crate) use` under #[cfg] is that macro', async () => {
    const lib = `#[cfg(unix)]
macro_rules! own { () => {} }
#[cfg(all(unix, test))]
pub(crate) use own;
mod m {
    fn t() { own!(); } // own
}
`;
    const r = await mapped('macro-own', { 'src/lib.rs': lib, 'src/c.rs': 'macro_rules! own { () => {} }\n' });
    expect(calledFrom(r, 'own')).toEqual({ 'src/lib.rs:2': [`src/lib.rs:${markIn(lib)('own')}`], 'src/c.rs:1': [] });
  });

  it('a function with the name of a macro does not hide the macro', async () => {
    const lib = `use b::mk as log_it;
fn go() {
    fn log_it() {}
    log_it!(); // macro
}
`;
    const r = await mapped('macro-and-function', { 'src/lib.rs': lib, 'src/b.rs': 'macro_rules! mk { () => {} }' });
    expect(calledFrom(r, 'mk')).toEqual({ 'src/b.rs:1': [`src/lib.rs:${markIn(lib)('macro')}`] });
  });

  it('by value: in brackets, as the whole body of a closure, in a comparison, as the number of a variant', async () => {
    const lib = `const LIM: u8 = 1;
static lower: u8 = 1;
fn cb() {}
enum E {
    A = LIM, // variant
    LIM = 2,
    B = lower, // variant in small letters
}
struct Kit { cb: fn() }
struct Other;
impl Other {
    fn cb(&self) {}
}
fn go(k: Kit) {
    h((cb)); // brackets
    (cb)(); // call
    ((cb))(); // call twice
    (k.cb)(); // field
    h(move || cb); // closure
    h(|cb| cb);
    if cb == other {} // comparison
    let y = lower + 1; // sum
}
`;
    const r = await mapped('by-value', { 'src/lib.rs': lib });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)}`);
    expect(calledFrom(r, 'LIM')).toEqual({ 'src/lib.rs:1': at('variant') });
    expect(calledFrom(r, 'lower')).toEqual({ 'src/lib.rs:2': at('variant in small letters', 'sum') });
    // Each place is named once.
    expect(calledFrom(r, 'cb')).toEqual({
      'src/lib.rs:3': at('brackets', 'call', 'call twice', 'closure', 'comparison'),
      // (k.cb)() calls a field, not a method.
      'src/lib.rs:12': [],
    });
  });

  it('super of an inline module is counted from the module, not from the file', async () => {
    const r = await mapped('supers', {
      'src/lib.rs': 'mod a;\nfn up() {}\n',
      'src/a.rs':
        'fn up() {}\nmod tests {\n    fn t() {\n        super::super::up();\n        super::up();\n    }\n}\n',
    });
    expect(calledFrom(r, 'up')).toEqual({ 'src/lib.rs:2': ['src/a.rs:4'], 'src/a.rs:1': ['src/a.rs:5'] });
  });

  it('names brought by `use` in the text of a macro: by value they are "maybe"', async () => {
    const r = await mapped('cfg-if', {
      'src/lib.rs':
        'mod a;\ncfg_if! {\n    if #[cfg(unix)] {\n        use a::pick;\n        use a::first as chosen;\n    } else {\n        use b::pick;\n        use b::{second as chosen};\n    }\n}\nfn go() {\n    all.map(pick);\n    all.map(other);\n    chosen();\n    all.map(chosen);\n}\n',
      'src/a.rs': 'pub fn pick() {}\npub fn other() {}\npub fn first() {}\n',
      'src/b.rs': 'pub fn second() {}\n',
    });
    expect(calledFrom(r, 'pick')).toEqual({ 'src/a.rs:1': ['src/lib.rs:12 maybe'] });
    expect(calledFrom(r, 'other')).toEqual({ 'src/a.rs:2': [] });
    // Under another name there: `use a::first as chosen`.
    const chosen = ['src/lib.rs:14 maybe', 'src/lib.rs:15 maybe'];
    expect(calledFrom(r, 'first')).toEqual({ 'src/a.rs:3': chosen });
    expect(calledFrom(r, 'second')).toEqual({ 'src/b.rs:1': chosen });
  });

  const ON = 'macro_rules! on { ($($t:tt)*) => { $($t)* } }\n';

  it('a `use` in the text of a macro: what it may bring is "maybe", and so is what the file has itself', async () => {
    const a =
      'pub fn open() {}\npub fn deep() {}\npub const LIMIT: u8 = 1;\npub struct Board;\nimpl Board {\n    pub fn new() {}\n}\n';
    const lib = (text: string) => ({ 'src/lib.rs': `mod a;\nfn open() {}\n${ON}${text}\n`, 'src/a.rs': a });
    const places = (text: string) => [`src/lib.rs:${4 + text.split('// call')[0].split('\n').length - 1} maybe`];
    const samples: Record<string, string> = {
      star: 'on! {\n    fn go() { use a::*; open() } // call\n}',
      one: 'on! {\n    fn go() { use a::open; open() } // call\n}',
      list: 'on! {\n    fn go() { use a::{Board, open}; open() } // call\n}',
      value: 'on! {\n    fn go() { use a::open; by(open) } // call\n}',
      after: 'on! {\n    fn go() { open(); } // call\n    use a::*;\n}',
      variable: 'fn go(open: u8) {\n    on! { use a::open; open() } // call\n}',
      block: 'on! {\n    fn go() { let open = 1; { use a::open; by(open) } } // call\n}',
      later: 'on! {\n    fn go() { let open = 1; { by(open); use a::*; } } // call\n}',
      rule: 'macro_rules! out {\n    () => { { use a::open; by(open) } }; // call\n}',
      attribute: 'on! {\n    use a::open;\n    #[case(open())] // call\n    fn go() {}\n}',
    };
    for (const [name, text] of Object.entries(samples)) {
      const r = await mapped(`macro-use-${name}`, lib(text));
      expect.soft(calledFrom(r, 'open'), name).toEqual({ 'src/a.rs:1': places(text), 'src/lib.rs:2': places(text) });
    }
    const renamed = 'on! {\n    fn go() { use a::{self, deep as open}; open() } // call\n}';
    const as = await mapped('macro-use-renamed', lib(renamed));
    expect.soft(calledFrom(as, 'deep')).toEqual({ 'src/a.rs:2': places(renamed) });
    expect.soft(calledFrom(as, 'open')['src/lib.rs:2']).toEqual(places(renamed));
    // A constant, a type and a module, each with one of the file.
    const kinds = `mod a;
mod b;
const LIMIT: u8 = 2;
struct Board;
impl Board { fn new() {} }
${ON}on! { fn go() { use a::*; by(LIMIT); Board::new(); } }
on! { fn far() { use b::a; a::open(); } }
`;
    const r = await mapped('macro-use-kinds', {
      'src/lib.rs': kinds,
      'src/a.rs': a,
      'src/b.rs': 'pub mod a;\n',
      'src/b/a.rs': 'pub fn open() {}\n',
    });
    const [go, far] = [['src/lib.rs:7 maybe'], ['src/lib.rs:8 maybe']];
    expect.soft(calledFrom(r, 'LIMIT')).toEqual({ 'src/a.rs:3': go, 'src/lib.rs:3': go });
    expect.soft(calledFrom(r, 'Board.new')).toEqual({ 'src/a.rs:6': go, 'src/lib.rs:5': go });
    expect.soft(calledFrom(r, 'open')).toEqual({ 'src/a.rs:1': far, 'src/b/a.rs:1': far });
    // The language may have the name too, but nothing of the project comes from there.
    const std = 'on! {\n    fn go() { use std::mem::*; open() } // call\n}';
    const s = await mapped('macro-use-std', lib(std));
    expect.soft(calledFrom(s, 'open')).toEqual({ 'src/a.rs:1': [], 'src/lib.rs:2': places(std) });
  });

  it('a `use` in the text of a macro may bring a name of the language, or a module by {self}', async () => {
    const r = await mapped('macro-use-drop', {
      'src/lib.rs': `mod a;\n${ON}on! { fn go() { use a::drop; drop(1) } }\n`,
      'src/a.rs': 'pub fn drop(x: u8) {}\n',
    });
    expect.soft(calledFrom(r, 'drop')).toEqual({ 'src/a.rs:1': ['src/lib.rs:3 maybe'] });
    const s = await mapped('macro-use-self', {
      'src/lib.rs': `mod a;\nmod b;\n${ON}on! { fn go() { use b::a::{self}; a::open() } }\n`,
      'src/a.rs': 'pub fn open() {}\n',
      'src/b.rs': 'pub mod a {\n    pub fn open() {}\n}\n',
    });
    const at = ['src/lib.rs:4 maybe'];
    expect.soft(calledFrom(s, 'open')).toEqual({ 'src/a.rs:1': at, 'src/b.rs:2': at });
  });

  it('a macro brought by a `use` in the text of a macro is "maybe" too', async () => {
    const r = await mapped('macro-use-macro', {
      'src/lib.rs': `mod a;\nmacro_rules! shout { () => {} }\n${ON}on! { fn go() { use a::shout; shout!(); } }\n`,
      'src/a.rs': 'macro_rules! shout { () => {} }\npub(crate) use shout;\n',
    });
    const at = ['src/lib.rs:4 maybe'];
    expect(calledFrom(r, 'shout')).toEqual({ 'src/a.rs:1': at, 'src/lib.rs:2': at });
  });

  it('const, static and let in the text of a macro: the same name of the file is "maybe" there', async () => {
    const consts: Record<string, string> = {
      const: 'const LIMIT: u8 = 2; by(LIMIT);',
      after: 'by(LIMIT); const LIMIT: u8 = 2;',
      static: 'static LIMIT: u8 = 2; by(LIMIT);',
      mut: 'static mut LIMIT: u8 = 2; by(LIMIT);',
    };
    for (const [name, text] of Object.entries(consts)) {
      const r = await mapped(`macro-${name}`, {
        'src/lib.rs': `const LIMIT: u8 = 1;\n${ON}on! { fn go() { ${text} } }\n`,
      });
      expect.soft(calledFrom(r, 'LIMIT'), name).toEqual({ 'src/lib.rs:1': ['src/lib.rs:3 maybe'] });
    }
    const lets: Record<string, string> = {
      call: 'let open = pick(); open();',
      before: 'open(); let open = 1;',
      inner: 'let open = 1; fn inner() { by(open); }',
      pattern: 'open(); let (open, _) = pair;',
    };
    for (const [name, text] of Object.entries(lets)) {
      const r = await mapped(`macro-let-${name}`, { 'src/lib.rs': `fn open() {}\n${ON}on! { fn go() { ${text} } }\n` });
      expect.soft(calledFrom(r, 'open'), name).toEqual({ 'src/lib.rs:1': ['src/lib.rs:3 maybe'] });
    }
  });

  it('other names after use, const, static and let in the text of a macro: this one stays exact', async () => {
    const lib = `mod a;
fn open() {}
const LIMIT: u8 = 1;
struct Board;
impl Board { fn new() {} }
${ON}on! { fn one() { use a::other; let x: Board = by(LIMIT); open(); } } // names
on! { fn two(p: *const Board) -> &'static Board { open(); Board::new() } } // types
on! { const fn three() -> impl Fn() + use<> { println!("use open; {}", LIMIT); open() } } // words
on! { fn four() { use a::Kind::*; open(); } } // enum
on! { fn five() { use a::*; let open = 1; by(open); } } // a variable
on! { fn six() { open(); } } // the next macro
on! { fn seven() { by(const { open() }); } } // a block
`;
    const r = await mapped('macro-sure', {
      'src/lib.rs': lib,
      'src/a.rs': 'pub fn other() {}\npub enum Kind { A }\n',
    });
    const at = (...marks: string[]) => marks.map((m) => `src/lib.rs:${markIn(lib)(m)}`);
    const open = at('names', 'types', 'words', 'enum', 'the next macro', 'a block');
    expect(calledFrom(r, 'open')).toEqual({ 'src/lib.rs:2': open });
    expect(calledFrom(r, 'LIMIT')).toEqual({ 'src/lib.rs:3': at('names', 'words') });
    expect(calledFrom(r, 'Board.new')).toEqual({ 'src/lib.rs:5': at('types') });
  });

  it('a name may be asked by the path of its module', async () => {
    const r = await mapped('paths', {
      'src/lib.rs': 'pub mod a;\npub mod b;\npub use a::Board as Desk;\npub use a::deep as low;\n',
      'src/a.rs':
        'pub fn deep() {}\npub struct Board;\nimpl Board {\n    pub fn new() {}\n}\nmod tests {\n    fn deep() {}\n}\n',
      'src/b/mod.rs': 'pub mod c;\npub fn deep() {}\npub use super::a::Board;\n',
      'src/b/c.rs': 'pub fn deep() {}\n',
      'crates/side-kit/src/lib.rs': 'pub mod a;\n',
      'crates/side-kit/src/a.rs': 'pub fn deep() {\n    fn inner() {}\n}\n',
    });
    const found = (name: string) =>
      code(r, 'find', name, '--short')
        .lines.filter((l) => /\.rs:\d+/.test(l))
        .map((l) => l.replace(/-\d+$/, ''))
        .sort();
    expect(found('crate::a::deep')).toEqual(['crates/side-kit/src/a.rs:1', 'src/a.rs:1']);
    expect(found('side_kit::a::deep')).toEqual(['crates/side-kit/src/a.rs:1']);
    // The crate is known by its folder; a function inside a function has no path in the language, only its place.
    expect(found('side_kit::a::deep::inner')).toEqual(['crates/side-kit/src/a.rs:2']);
    expect(found('b::deep')).toEqual(['src/b/mod.rs:2']);
    expect(found('crate::b::c::deep')).toEqual(['src/b/c.rs:1']);
    expect(found('a::tests::deep')).toEqual(['src/a.rs:7']);
    expect(found('crate::a::Board::new')).toEqual(['src/a.rs:4']);
    // By the path of `pub use` too.
    expect(found('crate::b::Board::new')).toEqual(['src/a.rs:4']);
    expect(code(r, 'find', 'crate::b::absent').out).not.toMatch(/\.rs:\d/);
  });

  it('a variable hides a function only where it is seen', async () => {
    const lib = `fn step(n: u8) {}
fn go(all: &[u8], x: Kit) {
    all.map(|step| step);
    all.map(step); // after a closure
    { let step = 1; f(step); }
    f(step); // after a block
    for step in all { f(step); }
    f(step); // after a loop
    for step in step(3) { f(step); } // its own list
    if let Some(step) = step(4) { f(step); } // its own condition
    if let Some(step) = x { f(step); } else { f(step); } // else
    while let Some(step) = step(5) { f(step); } // its own condition again
    match x { step if f(step) => step, _ => step }; // another branch
    let step = step(1); // its own value
    f(step);
    step(2);
}
fn guard(x: Kit) {
    match x { Some(n) if step(n) => step(1), _ => 1 }; // guard
}
fn text(x: Kit) {
    check!(all.map(|step| f(step)), f(step)); // macro: after a closure
    check!({ for step in x { f(step); } f(step) }); // macro: after a loop
    check!(match x { Some(step) => f(step), _ => f(step) }); // macro: another branch
    check!({ f(step); let step = 1; f(step) }); // macro: a name of let
    check!({ let step = kit; step(1) }); // macro: a call of a variable
}
`;
    const r = await mapped('scopes', { 'src/lib.rs': lib });
    const at = (mark: string) => `src/lib.rs:${markIn(lib)(mark)}`;
    expect(calledFrom(r, 'step')).toEqual({
      'src/lib.rs:1': [
        at('after a closure'),
        at('after a block'),
        at('after a loop'),
        at('its own list'),
        at('its own condition'),
        at('else'),
        at('its own condition again'),
        at('another branch'),
        at('its own value'),
        at('guard'),
        at('macro: after a closure'),
        at('macro: after a loop'),
        at('macro: another branch'),
        `${at('macro: a name of let')} maybe`,
        `${at('macro: a call of a variable')} maybe`,
      ],
    });
  });

  it('names in other alphabets: a variable is not a function, a type is a type', async () => {
    const r = await mapped('alphabets', {
      'src/lib.rs': `fn шаг() {}
fn größe() {}
fn go(шаг: u8, r#try: u8) {
    f(шаг);
    let größe = 1;
    f(größe);
    check!(xs.map(|größe| [größe]));
    f(r#try);
}
fn r#try() {}
fn other() {
    f(шаг);
    check!(f(größe));
    Доска::новая();
}
impl other::Доска {
    fn новая() {}
}
`,
    });
    expect(calledFrom(r, 'шаг')).toEqual({ 'src/lib.rs:1': ['src/lib.rs:12'] });
    expect(calledFrom(r, 'größe')).toEqual({ 'src/lib.rs:2': ['src/lib.rs:13'] });
    expect(calledFrom(r, 'try')).toEqual({ 'src/lib.rs:10': [] });
    expect(calledFrom(r, 'новая')).toEqual({ 'src/lib.rs:17': ['src/lib.rs:14'] });
  });

  it('a constant inside a function is not in the map and hides the one outside', async () => {
    const r = await mapped('inner-const', {
      'src/lib.rs': `const LIMIT: u8 = 1;
fn go() {
    const LIMIT: u8 = 2;
    static INNER: u8 = 3;
    f(LIMIT, INNER);
}
fn other() {
    f(LIMIT);
}
const _: () = { const BLOCK: u8 = 1; };
mod m {
    pub static mut SEEN: u8 = 1;
}
`,
    });
    const map = cm.readMap(mapFile(r));
    const kinds = map.files[0].symbols.map((s: any) => `${s.kind} ${s.q}`);
    expect(kinds.sort()).toEqual(
      ['const LIMIT', 'function go', 'function other', 'module m', 'variable m.SEEN'].sort(),
    );
    expect(calledFrom(r, 'LIMIT')).toEqual({ 'src/lib.rs:1': ['src/lib.rs:8'] });
  });

  it('names every file has: drop() and Some() are of the language until the file has its own', async () => {
    const r = await mapped('prelude', {
      'src/lib.rs': `mod kit;
fn go(x: u8) {
    drop(x);
    Some(x);
    drop::<u8>(x);
}
`,
      'src/kit.rs': `pub fn drop(n: u8) {}
pub struct Some(u8);
fn own() {
    drop(1);
    Some(1);
}
`,
    });
    expect(calledFrom(r, 'drop')).toEqual({ 'src/kit.rs:1': ['src/kit.rs:4'] });
    expect(calledFrom(r, 'Some')).toEqual({ 'src/kit.rs:2': ['src/kit.rs:5'] });
  });
});

describe('maps made before Rust', { timeout: 120000 }, () => {
  it.each([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])(
    'the CLI does not answer by a map of the rules %i',
    async (extract) => {
      const r = await mapped(`rules-${extract}`, { 'src/lib.rs': 'fn helper() {}\n' });
      expect(code(r, 'find', 'helper').status).toBe(0);
      const old = cm.readMap(mapFile(r));
      cm.writeMap(mapFile(r), { ...old, head: { ...old.head, extract } });
      expect(cm.readMap(mapFile(r))).toBeNull();
      const a = code(r, 'find', 'helper');
      expect(a.status, a.out).toBe(3);
      expect(a.err).toContain('старой версии');
    },
  );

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
