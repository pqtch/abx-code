export default { name: "echo", effects: [], description: "Return the input.", input: { type: "object", properties: { msg: { type: "string" } } }, run: async (i: any) => ({ echoed: i.msg }) };
