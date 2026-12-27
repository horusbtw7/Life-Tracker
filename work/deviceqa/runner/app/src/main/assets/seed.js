const state = Planner.initial();
state.sleep[4].bed = '22:15';
state.tasks.push({id:'v1',title:'Previous version task',date:'',unit:'none',interval:1,alert:false,done:false});
if(!Phone.save(JSON.stringify(state), JSON.stringify(Planner.rules(state)))) throw Error('v1 save');
return 'PASS seeded legacy sleep and task through the installed v1 bridge';
