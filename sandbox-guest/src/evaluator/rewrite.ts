import * as acorn from 'acorn';

/**
 * Rewrites JavaScript (module) code into a script that can be evaluated
 * with indirect eval. Top-level declarations are hoisted into global
 * variables, so that they persist between evaluations. Imports are loaded
 * with global __repl.import(), see main.ts.
 * @returns Script that evaluates to a promise of the last expression's value.
 */
export function rewrite(code: string): string {
    const ast = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'module',
        allowAwaitOutsideFunction: true,
        allowHashBang: true,
    });
    const src = (node: acorn.Node) => code.slice(node.start, node.end);

    const names = new Set<string>();
    const functions: string[] = [];
    const edits: { start: number; end: number; text: string }[] = [];
    let importCount = 0;

    function declare(decl: acorn.Declaration): string {
        switch (decl.type) {
            case 'VariableDeclaration': {
                const parts: string[] = [];
                for (const d of decl.declarations) {
                    collectNames(d.id, names);
                    if (d.init) {
                        parts.push(`(${src(d.id)} = ${src(d.init)});`);
                    } else if (decl.kind !== 'var') {
                        // Re-declaration resets let to undefined
                        parts.push(`(${src(d.id)} = undefined);`);
                    }
                }
                return parts.join(' ');
            }
            case 'FunctionDeclaration':
                // Kept in place, so that JS hoists it inside the wrapper
                // function. Then exported to global at start of wrapper.
                names.add(decl.id.name);
                functions.push(decl.id.name);
                return src(decl); // Without export keyword, if any
            case 'ClassDeclaration':
                names.add(decl.id.name);
                return `${decl.id.name} = ${src(decl)};`;
        }
    }

    function importDecl(decl: acorn.ImportDeclaration): string {
        let options = '';
        if (decl.attributes.length > 0) {
            const attrs = decl.attributes
                .map((a) => `${src(a.key)}: ${src(a.value)}`)
                .join(', ');
            options = `, { with: { ${attrs} } }`;
        }
        const load = `await __repl.import(${src(decl.source)}${options})`;
        if (decl.specifiers.length === 0) {
            return `${load};`; // Side-effect import
        }
        const mod = `__repl_import${importCount++}`;
        const parts = [`const ${mod} = ${load};`];
        for (const spec of decl.specifiers) {
            names.add(spec.local.name);
            let value: string;
            if (spec.type === 'ImportDefaultSpecifier') {
                value = `${mod}.default`;
            } else if (spec.type === 'ImportNamespaceSpecifier') {
                value = mod;
            } else {
                const imported =
                    spec.imported.type === 'Identifier'
                        ? spec.imported.name
                        : String(spec.imported.value);
                value = `${mod}[${JSON.stringify(imported)}]`;
            }
            parts.push(`${spec.local.name} = ${value};`);
        }
        return parts.join(' ');
    }

    const body = ast.body;
    for (const [i, stmt] of body.entries()) {
        let text: string | undefined;
        switch (stmt.type) {
            case 'VariableDeclaration':
            case 'FunctionDeclaration':
            case 'ClassDeclaration':
                text = declare(stmt);
                break;
            case 'ImportDeclaration':
                text = importDecl(stmt);
                break;
            case 'ExportNamedDeclaration':
                text = stmt.declaration ? declare(stmt.declaration) : '';
                break;
            case 'ExportDefaultDeclaration': {
                const decl = stmt.declaration;
                if (
                    (decl.type === 'FunctionDeclaration' ||
                        decl.type === 'ClassDeclaration') &&
                    decl.id
                ) {
                    text = declare(decl);
                } else {
                    // Expression, or anonymous function or class
                    text = `(${src(decl)});`;
                }
                break;
            }
            case 'ExportAllDeclaration':
                text = '';
                break;
            case 'ExpressionStatement':
                if (i === body.length - 1) {
                    text = `return (${src(stmt.expression)});`;
                }
                break;
        }
        if (text !== undefined) {
            edits.push({ start: stmt.start, end: stmt.end, text });
        }
    }

    let rewritten = code;
    for (const edit of edits.reverse()) {
        rewritten =
            rewritten.slice(0, edit.start) +
            edit.text +
            rewritten.slice(edit.end);
    }
    // var at top level of indirect eval creates (or reuses) a global
    const vars = names.size > 0 ? `var ${[...names].join(', ')}; ` : '';
    const exports = functions
        .map((name) => `globalThis[${JSON.stringify(name)}] = ${name};`)
        .join(' ');
    // Prefix is kept on first line, so that line numbers are not shifted
    return `${vars}(async () => { 'use strict'; ${exports} ${rewritten}\n})()\n//# sourceURL=repl-input.js`;
}

function collectNames(pattern: acorn.Pattern, names: Set<string>) {
    switch (pattern.type) {
        case 'Identifier':
            names.add(pattern.name);
            break;
        case 'ObjectPattern':
            for (const prop of pattern.properties) {
                collectNames(
                    prop.type === 'RestElement' ? prop.argument : prop.value,
                    names,
                );
            }
            break;
        case 'ArrayPattern':
            for (const elem of pattern.elements) {
                if (elem) {
                    collectNames(elem, names);
                }
            }
            break;
        case 'AssignmentPattern':
            collectNames(pattern.left, names);
            break;
        case 'RestElement':
            collectNames(pattern.argument, names);
            break;
        // MemberExpression can't appear in declarations
    }
}
