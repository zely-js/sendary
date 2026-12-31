(function(modules) {
  var __serpack_module_cache__={};
  function __serpack_require__(id){
    if (!id.startsWith("sp:")) return require(id);
    var key=id.slice(3);
    if (__serpack_module_cache__[key]) return __serpack_module_cache__[key];
    const module={exports:{}};
    __serpack_module_cache__[key]="__serpack_module_pending__";
    modules[key].call(module.exports, __serpack_require__, require, module, module.exports);
    __serpack_module_cache__[key]=module.exports;
    return module.exports;
  }
  __serpack_require__.resolve=require.resolve;
  __serpack_require__.cache=require.cache;
  module.exports=__serpack_require__("sp:0");
})({
/* [0] scripts\build.ts */
"0": (function(require,__non_serpack_require__,module,exports) {
Object.defineProperty(exports, "__esModule", {
    value: true
});
const _esbuild = require("esbuild");
const _esbuildnodeexternals = require("esbuild-node-externals");
const _nodefs = require("node:fs");
const _glob = /*#__PURE__*/ _interop_require_wildcard(require("glob"));
const _nodepath = require("node:path");
const _sp1 = require("sp:1");
function asyncGeneratorStep(gen, resolve, reject, _next, _throw, key, arg) {
    try {
        var info = gen[key](arg);
        var value = info.value;
    } catch (error) {
        reject(error);
        return;
    }
    if (info.done) resolve(value);
    else Promise.resolve(value).then(_next, _throw);
}
function _async_to_generator(fn) {
    return function() {
        var self = this, args = arguments;
        return new Promise(function(resolve, reject) {
            var gen = fn.apply(self, args);
            function _next(value) {
                asyncGeneratorStep(gen, resolve, reject, _next, _throw, "next", value);
            }
            function _throw(err) {
                asyncGeneratorStep(gen, resolve, reject, _next, _throw, "throw", err);
            }
            _next(undefined);
        });
    };
}
function _define_property(obj, key, value) {
    if (key in obj) {
        Object.defineProperty(obj, key, {
            value: value,
            enumerable: true,
            configurable: true,
            writable: true
        });
    } else obj[key] = value;
    return obj;
}
function _getRequireWildcardCache(nodeInterop) {
    if (typeof WeakMap !== "function") return null;
    var cacheBabelInterop = new WeakMap();
    var cacheNodeInterop = new WeakMap();
    return (_getRequireWildcardCache = function(nodeInterop) {
        return nodeInterop ? cacheNodeInterop : cacheBabelInterop;
    })(nodeInterop);
}
function _interop_require_wildcard(obj, nodeInterop) {
    if (!nodeInterop && obj && obj.__esModule) return obj;
    if (obj === null || typeof obj !== "object" && typeof obj !== "function") return {
        default: obj
    };
    var cache = _getRequireWildcardCache(nodeInterop);
    if (cache && cache.has(obj)) return cache.get(obj);
    var newObj = {
        __proto__: null
    };
    var hasPropertyDescriptor = Object.defineProperty && Object.getOwnPropertyDescriptor;
    for(var key in obj){
        if (key !== "default" && Object.prototype.hasOwnProperty.call(obj, key)) {
            var desc = hasPropertyDescriptor ? Object.getOwnPropertyDescriptor(obj, key) : null;
            if (desc && (desc.get || desc.set)) Object.defineProperty(newObj, key, desc);
            else newObj[key] = obj[key];
        }
    }
    newObj.default = obj;
    if (cache) cache.set(obj, newObj);
    return newObj;
}
function _object_spread(target) {
    for(var i = 1; i < arguments.length; i++){
        var source = arguments[i] != null ? arguments[i] : {};
        var ownKeys = Object.keys(source);
        if (typeof Object.getOwnPropertySymbols === "function") {
            ownKeys = ownKeys.concat(Object.getOwnPropertySymbols(source).filter(function(sym) {
                return Object.getOwnPropertyDescriptor(source, sym).enumerable;
            }));
        }
        ownKeys.forEach(function(key) {
            _define_property(target, key, source[key]);
        });
    }
    return target;
}
function ownKeys(object, enumerableOnly) {
    var keys = Object.keys(object);
    if (Object.getOwnPropertySymbols) {
        var symbols = Object.getOwnPropertySymbols(object);
        if (enumerableOnly) {
            symbols = symbols.filter(function(sym) {
                return Object.getOwnPropertyDescriptor(object, sym).enumerable;
            });
        }
        keys.push.apply(keys, symbols);
    }
    return keys;
}
function _object_spread_props(target, source) {
    source = source != null ? source : {};
    if (Object.getOwnPropertyDescriptors) Object.defineProperties(target, Object.getOwnPropertyDescriptors(source));
    else {
        ownKeys(Object(source)).forEach(function(key) {
            Object.defineProperty(target, key, Object.getOwnPropertyDescriptor(source, key));
        });
    }
    return target;
}
const buildPkgs = _glob.globSync([
    'packages/**/*/build.json'
]);
const isProd = !process.argv.includes('--dev');
const run = ()=>_async_to_generator(function*() {
        const tasks = [];
        for (const pkg of buildPkgs){
            console.log(`> ${(0, _nodepath.join)(process.cwd(), pkg)}`);
            const config = JSON.parse((0, _nodefs.readFileSync)((0, _nodepath.join)(process.cwd(), pkg), 'utf-8'));
            const buildBase = (0, _nodepath.dirname)(pkg);
            const outdir = (0, _nodepath.join)(buildBase, 'dist');
            const outdirTypes = (0, _nodepath.join)(buildBase, 'types');
            if ((0, _nodefs.existsSync)(outdir)) {
                (0, _nodefs.rmSync)(outdir, {
                    recursive: true,
                    force: true
                });
            }
            if ((0, _nodefs.existsSync)(outdirTypes)) {
                (0, _nodefs.rmSync)(outdirTypes, {
                    recursive: true,
                    force: true
                });
            }
            const baseConfig = {
                entryPoints: config.map((entry)=>(0, _nodepath.join)(buildBase, entry)),
                logLevel: 'info',
                platform: 'node',
                outbase: (0, _nodepath.join)(buildBase, './src'),
                outdir: (0, _nodepath.join)(buildBase, './dist'),
                metafile: true,
                external: [
                    '$sendary-manifest',
                    '$sendary-client',
                    '$sendary-router',
                    '$sendary-pages',
                    '$sendary-docs-config',
                    '$sendary-docs-theme',
                    '$sendary-i18n-config'
                ],
                jsx: 'automatic',
                plugins: [
                    (0, _esbuildnodeexternals.nodeExternalsPlugin)({
                        packagePath: (0, _nodepath.join)(buildBase, 'package.json')
                    }),
                    _sp1.esmSplitCodeToCjs
                ]
            };
            console.log(outdir);
            const esmBuild = ()=>(0, _esbuild.build)(_object_spread_props(_object_spread({}, baseConfig), {
                    format: 'esm',
                    bundle: true,
                    chunkNames: 'chunks/[hash]',
                    minifySyntax: true,
                    outExtension: {
                        '.js': '.mjs'
                    },
                    define: {
                        __DEV__: (!isProd).toString()
                    }
                }));
            tasks.push(esmBuild());
        }
        yield Promise.all(tasks);
    })();
run().catch((err)=>{
    console.error(err);
    process.exit(1);
});

}),
/* [1] scripts\splitting.ts */
"1": (function(require,__non_serpack_require__,module,exports) {
// https://github.com/evanw/esbuild/issues/16#issuecomment-1817213133
Object.defineProperty(exports, "__esModule", {
    value: true
});
Object.defineProperty(exports, "esmSplitCodeToCjs", {
    enumerable: true,
    get: function() {
        return esmSplitCodeToCjs;
    }
});
const _esbuild = /*#__PURE__*/ _interop_require_default(require("esbuild"));
function asyncGeneratorStep(gen, resolve, reject, _next, _throw, key, arg) {
    try {
        var info = gen[key](arg);
        var value = info.value;
    } catch (error) {
        reject(error);
        return;
    }
    if (info.done) resolve(value);
    else Promise.resolve(value).then(_next, _throw);
}
function _async_to_generator(fn) {
    return function() {
        var self = this, args = arguments;
        return new Promise(function(resolve, reject) {
            var gen = fn.apply(self, args);
            function _next(value) {
                asyncGeneratorStep(gen, resolve, reject, _next, _throw, "next", value);
            }
            function _throw(err) {
                asyncGeneratorStep(gen, resolve, reject, _next, _throw, "throw", err);
            }
            _next(undefined);
        });
    };
}
function _interop_require_default(obj) {
    return obj && obj.__esModule ? obj : {
        default: obj
    };
}
const esmSplitCodeToCjs = {
    name: 'esmSplitCodeToCjs',
    setup (build) {
        build.onEnd((result)=>_async_to_generator(function*() {
                var _ref;
                var _result_metafile;
                const outFiles = Object.keys((_ref = (_result_metafile = result.metafile) === null || _result_metafile === void 0 ? void 0 : _result_metafile.outputs) !== null && _ref !== void 0 ? _ref : {});
                const jsFiles = outFiles.filter((f)=>f.endsWith('mjs') || f.endsWith('js'));
                yield _esbuild.default.build({
                    outdir: build.initialOptions.outdir,
                    entryPoints: jsFiles,
                    allowOverwrite: true,
                    format: 'cjs',
                    logLevel: 'info',
                    outExtension: {
                        '.js': '.js'
                    }
                });
            })());
    }
};

}),
});