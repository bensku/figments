---
# Skill name. Corresponds to directory name inside the sandbox.
name: demo
# Skill description to show in the skill list.
description: Does nothing. Use when user asks to check if skills are working.
# Space-separated list of tools used by this skill. These are allowed by default if the skill is allowed
# If any of them does not exist on the instance, the skill is disabled!
# If tool requires approval, this does NOT bypass that!
allowed-tools: noop echo
---
If you can see this, skill loading is working!

You should be able to call some testing tools:
```ts
await tools.noop(); // Does nothing
console.log(await tools.echo('Hello world')); // Returns given string
```