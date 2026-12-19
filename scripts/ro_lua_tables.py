"""Read data tables out of compiled Lua 5.1 client files (.lub) without running any client code.

Only the instructions that build constant tables are evaluated (constants, globals, table
reads/writes and list stores). Function bodies are never run: closures become placeholders,
and calls or arithmetic leave nil, so a file that computes its data at load time reads as
incomplete rather than executing anything.
Format reference: "A No-Frills Introduction to Lua 5.1 VM Instructions" (K.-H. Man).
"""
import struct


class Closure:
    """A function value from the file; never executed."""


class _Reader:
    def __init__(self, data):
        if data[:4] != b"\x1bLua" or data[4] != 0x51:
            raise ValueError("Not a Lua 5.1 chunk")
        endian, self.int_size, self.size_t, self.instr, self.num_size, integral = data[6:12]
        if endian != 1 or self.instr != 4 or self.num_size != 8 or integral:
            raise ValueError("Unsupported Lua 5.1 chunk layout")
        self.data, self.at = data, 12

    def take(self, size):
        if self.at + size > len(self.data):
            raise ValueError("Truncated Lua chunk")
        chunk = self.data[self.at:self.at + size]
        self.at += size
        return chunk

    def integer(self, size):
        return int.from_bytes(self.take(size), "little")

    def string(self):
        size = self.integer(self.size_t)
        return self.take(size)[:-1] if size else None

    def function(self):
        self.string()  # source name
        self.integer(self.int_size); self.integer(self.int_size)
        upvalues = self.take(4)[0]  # upvalues, params, vararg flag, max stack
        code = [self.integer(4) for _ in range(self.integer(self.int_size))]
        constants = []
        for _ in range(self.integer(self.int_size)):
            kind = self.take(1)[0]
            if kind == 0:
                constants.append(None)
            elif kind == 1:
                constants.append(bool(self.take(1)[0]))
            elif kind == 3:
                value = struct.unpack("<d", self.take(8))[0]
                constants.append(int(value) if value.is_integer() else value)
            elif kind == 4:
                constants.append(self.string())
            else:
                raise ValueError(f"Unknown Lua constant type {kind}")
        protos = [self.function() for _ in range(self.integer(self.int_size))]
        for _ in range(self.integer(self.int_size)):
            self.integer(self.int_size)  # line info
        for _ in range(self.integer(self.int_size)):
            self.string(); self.integer(self.int_size); self.integer(self.int_size)  # locals
        for _ in range(self.integer(self.int_size)):
            self.string()  # upvalue names
        return code, constants, protos, upvalues


def read_lua_tables(data, encoding="cp949"):
    """Return the globals a .lub defines at load time. Strings are decoded with `encoding`."""
    reader = _Reader(data)
    code, constants, protos, _ = reader.function()
    decode = lambda value: value.decode(encoding, "replace") if isinstance(value, bytes) else value
    constants = [decode(value) for value in constants]
    env, registers = {}, {}
    rk = lambda x: constants[x & 255] if x & 256 else registers.get(x)
    pc = 0
    while pc < len(code):
        word = code[pc]; pc += 1
        op, a = word & 63, (word >> 6) & 255
        c, b, bx = (word >> 14) & 511, (word >> 23) & 511, word >> 14
        if op == 0: registers[a] = registers.get(b)                       # MOVE
        elif op == 1: registers[a] = constants[bx]                         # LOADK
        elif op == 2:                                                      # LOADBOOL
            registers[a] = bool(b)
            pc += 1 if c else 0
        elif op == 3:                                                      # LOADNIL
            for r in range(a, b + 1): registers[r] = None
        elif op == 5: registers[a] = env.get(constants[bx])               # GETGLOBAL
        elif op == 6:                                                      # GETTABLE
            table = registers.get(b)
            registers[a] = table.get(rk(c)) if isinstance(table, dict) else None
        elif op == 7: env[constants[bx]] = registers.get(a)               # SETGLOBAL
        elif op == 9:                                                      # SETTABLE
            table = registers.get(a)
            if isinstance(table, dict) and rk(b) is not None: table[rk(b)] = rk(c)
        elif op == 10: registers[a] = {}                                   # NEWTABLE
        elif op == 35:                                                     # SETLIST
            if c == 0: c = code[pc]; pc += 1
            table = registers.get(a)
            if isinstance(table, dict):
                for i in range(1, b + 1): table[(c - 1) * 50 + i] = registers.get(a + i)
        elif op == 37:                                                     # CLOSURE (never run)
            registers[a] = Closure()
            pc += protos[bx][3]  # skip its upvalue pseudo-instructions
        elif op == 30: break                                               # RETURN
        elif op in (22, 36): pass                                          # JMP / CLOSE: no data
        else: registers[a] = None                                          # anything computed
    return env
