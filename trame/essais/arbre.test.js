import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { Y, SCHEMA, trame, nouveau_doc, copier, synchroniser, forme } from './commun.js'
import { create_trame } from '../trame.js'

test('ajout, ordre et déplacement', () =>
{
    const doc = nouveau_doc()
    const a = trame.add(doc, { type: 'groupe' })
    const b = trame.add(doc, { type: 'groupe' })
    const c = trame.add(doc, { type: 'texte', index: 1 })
    assert.deepEqual(forme(doc), { root: [ a, c, b ] })
    trame.move(doc, c, a)
    trame.move(doc, b, 'root', 0)
    assert.deepEqual(forme(doc), { root: [ b, { [a]: [ c ] } ] })
})

test('orphelin et type inconnu', () =>
{
    const doc = nouveau_doc()
    const a = trame.add(doc, { type: 'groupe' })
    const b = trame.add(doc, { type: 'texte', parent: a })
    const inconnu = new Y.Map()
    doc.getMap('nodes').set('INCONNU', inconnu)
    inconnu.set('type', 'video')
    inconnu.set('parent', 'root')
    trame.remove(doc, a)
    assert.deepEqual(forme(doc), 'root')

    const c = trame.add(doc, { type: 'groupe' })
    const d = trame.add(doc, { type: 'texte', parent: c })
    doc.getMap('nodes').delete(c)
    const resolu = trame.resolve(doc)
    assert.deepEqual(forme(doc), { root: [ d ] })
    assert.equal(resolu.ignored.get('INCONNU'), 'unknown_type')
    assert.ok(!resolu.nodes.has(b))
})

test('enfant refusé par son parent', () =>
{
    const doc = nouveau_doc()
    const t = trame.add(doc, { type: 'texte' })
    const g = trame.add(doc, { type: 'groupe' })
    doc.getMap('nodes').get(g).set('parent', t)
    assert.deepEqual(forme(doc), { root: [ t, g ] })
})

test('cycle par déplacements simultanés : même résultat partout', () =>
{
    const doc1 = nouveau_doc()
    const a = trame.add(doc1, { type: 'groupe' })
    const b = trame.add(doc1, { type: 'groupe' })
    const doc2 = copier(doc1)

    trame.move(doc1, a, b)
    trame.move(doc2, b, a)
    synchroniser(doc1, doc2)

    assert.deepEqual(forme(doc1), forme(doc2))
    const [ petit, grand ] = [ a, b ].sort()
    assert.deepEqual(forme(doc1), { root: [ { [petit]: [ grand ] } ] })
})

test('max_children : les derniers ignorés, quel que soit l\'ordre d\'arrivée', () =>
{
    const t1 = create_trame(Y, { ...SCHEMA, nodes: { ...SCHEMA.nodes, root: { children: [ 'groupe', 'texte' ], max_children: 1 } } })
    const doc1 = new Y.Doc()
    t1.init(doc1)
    const doc2 = copier(doc1)
    const a = t1.add(doc1, { type: 'groupe' })
    const b = t1.add(doc2, { type: 'groupe' })
    const x = t1.add(doc2, { type: 'texte', parent: b })
    synchroniser(doc1, doc2)
    assert.deepEqual(forme(doc1, t1), forme(doc2, t1))
    assert.equal(t1.resolve(doc1).root.children.length, 1)
    assert.equal(t1.resolve(doc1).ignored.get([ a, b ].sort()[1]), 'too_many_children')
    assert.ok(x)
})

test('même état, ordre d\'application différent : même arbre', () =>
{
    const base = nouveau_doc()
    const docs = [ copier(base), copier(base), copier(base) ]
    const ids  = docs.map(doc => trame.add(doc, { type: 'groupe' }))
    trame.add(docs[0], { type: 'texte', parent: ids[0] })
    trame.move(docs[1], ids[1], 'root', 0)
    const mises = docs.map(doc => Y.encodeStateAsUpdate(doc))
    const ordre1 = copier(base), ordre2 = copier(base)
    mises.forEach(m => Y.applyUpdate(ordre1, m))
    mises.reverse().forEach(m => Y.applyUpdate(ordre2, m))
    assert.deepEqual(forme(ordre1), forme(ordre2))
    assert.deepEqual(trame.to_json(ordre1), trame.to_json(ordre2))
})

test('repair écrit les rattachements, une seule fois', () =>
{
    const doc1 = nouveau_doc()
    const a = trame.add(doc1, { type: 'groupe' })
    const b = trame.add(doc1, { type: 'groupe' })
    const doc2 = copier(doc1)
    trame.move(doc1, a, b)
    trame.move(doc2, b, a)
    synchroniser(doc1, doc2)
    const avant = forme(doc1)
    assert.equal(trame.repair(doc1), 1)
    assert.equal(trame.repair(doc1), 0)
    assert.deepEqual(forme(doc1), avant)
})

test('min_children : nœuds créés avec un document neuf', () =>
{
    const t = create_trame(Y, { nodes: { root: { children: [ 'texte' ], min_children: 1 }, texte: SCHEMA.nodes.texte } })
    const doc = new Y.Doc()
    t.init(doc)
    t.init(doc)
    assert.equal(t.resolve(doc).root.children.length, 1)
    assert.equal(t.resolve(doc).root.children[0].type, 'texte')
    assert.throws(() => create_trame(Y, { nodes: { root: { children: [ 'texte' ], min_children: 2, max_children: 1 }, texte: {} } }), /max_children/)
})
