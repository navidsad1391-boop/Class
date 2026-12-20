import {makeServer} from '../server/index.mjs';
const app=makeServer();app.server.listen(4102,'0.0.0.0');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit()));
