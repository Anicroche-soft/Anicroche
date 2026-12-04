import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { Y, trame, nouveau_doc } from './commun.js'
import { create_trame } from '../trame.js'

const JSON_PAGE = {
    version : 1,
    root    : {
        id       : 'root',
        type     : 'root',
        children : [
            {
                id      : 'T1',
                type    : 'texte',
                contenu : [
                    { type: 'titre', content: [ { type: 'text', text: 'Un titre' } ] },
                    { type: 'paragraphe', content: [
                        { type: 'text', text: 'Du texte ' },
                        { type: 'text', text: 'en gras', marks: [ { type: 'gras' } ] },
                        { type: 'text', text: ' puis normal.' }
                    ] },
                    { type: 'paragraphe', content: [] }
                ]
            },
            { id: 'G1', type: 'groupe', nom: 'Groupe', hidden: true, children: [] }
        ]
    }
}

test('copie JSON : aller-retour', () =>
{
    const doc = new Y.Doc()
    trame.from_json(doc, JSON_PAGE)
    assert.deepEqual(trame.to_json(doc), JSON_PAGE)
})

test('contraintes d\'un titre : un bloc, sans marques', () =>
{
    const titre = create_trame(Y, {
        nodes : {
            root  : { children: [ 'texte' ], max_children: 1 },
            texte : { properties: { contenu: { type: 'rich_text', blocks: [ 'paragraphe' ], max_blocks: 1 } } }
        }
    })
    const doc = new Y.Doc()
    trame.from_json(doc, JSON_PAGE)
    assert.deepEqual(titre.to_json(doc).root.children, [ {
        id      : 'T1',
        type    : 'texte',
        contenu : [ { type: 'paragraphe', content: [ { type: 'text', text: 'Un titre Du texte en gras puis normal.' } ] } ]
    } ])
})

test('nœud de texte neuf et modification du fragment', () =>
{
    const doc = nouveau_doc()
    const id  = trame.add(doc, { type: 'texte' })
    const fragment = doc.getMap('nodes').get(id).get('contenu')
    assert.ok(fragment instanceof Y.XmlFragment)
    const p = new Y.XmlElement('inconnu')
    fragment.push([ p ])
    p.push([ new Y.XmlText('Bonjour') ])
    assert.deepEqual(trame.to_json(doc).root.children[0].contenu, [ { type: 'paragraphe', content: [ { type: 'text', text: 'Bonjour' } ] } ])
})

test('migrations et version plus récente', () =>
{
    const doc = nouveau_doc()
    trame.add(doc, { type: 'groupe' })
    const v2 = create_trame(Y, {
        version    : 2,
        nodes      : trame.schema.nodes,
        migrations : { 2: (d) => d.getMap('nodes').forEach(n => n.get('type') === 'groupe' && n.set('nom', 'migré')) }
    })
    assert.equal(v2.migrate(doc), true)
    assert.equal(doc.getMap('meta').get('version'), 2)
    assert.equal(v2.to_json(doc).root.children[0].nom, 'migré')
    assert.equal(trame.migrate(doc), false)
})

test('schéma invalide', () =>
{
    assert.throws(() => create_trame(Y, { nodes: {} }), /racine/)
    assert.throws(() => create_trame(Y, { nodes: { root: { children: [ 'x' ] } } }), /inconnu/)
    assert.throws(() => create_trame(Y, { nodes: { root: {}, t: { properties: { id: 'text' } } } }), /réservé/)
    assert.throws(() => create_trame({}, { nodes: { root: {} } }), /Yjs/)
})

test('instance : posée à la création, renouvelée par from_json', () =>
{
    const doc = new Y.Doc()
    trame.init(doc)
    const premiere = trame.instance(doc)
    trame.init(doc)
    assert.equal(trame.instance(doc), premiere)
    const copie = new Y.Doc()
    trame.from_json(copie, trame.to_json(doc))
    assert.ok(trame.instance(copie) && trame.instance(copie) !== premiere)
})

test('propriétés simples : valeurs permises, bornes et valeur imposée', () =>
{
    const t = create_trame(Y, { nodes: {
        root  : { children: [ 'boite' ] },
        boite : { properties: {
            direction : { type: 'text', values: [ 'verticale', 'horizontale' ], default: 'verticale' },
            ecart     : { type: 'number', min: 0, max: 100, default: 0 },
            marge     : { type: 'number', fixed: 8 }
        } }
    } })
    const doc = new Y.Doc()
    t.init(doc)
    const id = t.add(doc, { type: 'boite' })
    const carte = doc.getMap('nodes').get(id)
    carte.set('direction', 'diagonale')
    carte.set('ecart', 500)
    carte.set('marge', 3)
    const json = t.to_json(doc).root.children[0]
    assert.deepEqual([ json.direction, json.ecart, json.marge ], [ 'verticale', 100, 8 ])
    carte.set('direction', 'horizontale')
    carte.set('ecart', -4)
    assert.deepEqual([ t.read(doc, id, 'direction'), t.read(doc, id, 'ecart') ], [ 'horizontale', 0 ])
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { n: { type: 'number', min: 5, max: 1 } } } } }), /min/)
})

const PROPRIETE_LISTES = {
    type       : 'rich_text',
    blocks     : [ 'paragraphe', 'liste_puces', 'liste_numerotee' ],
    containers : {
        liste_puces     : [ 'element_liste' ],
        liste_numerotee : [ 'element_liste' ],
        element_liste   : [ 'paragraphe', 'liste_puces', 'liste_numerotee' ]
    },
    marks      : [ 'gras', 'lien', 'taille' ]
}

const trame_listes = create_trame(Y, { nodes: { root: { children: [ 'texte' ] }, texte: { properties: { contenu: PROPRIETE_LISTES } } } })

const DOC_LISTES = { version: 1, root: { id: 'root', type: 'root', children: [ { id: 'T', type: 'texte', contenu: [
    { type: 'paragraphe', content: [ { type: 'text', text: 'Avant ' }, { type: 'text', text: 'grand', marks: [ { type: 'taille', attrs: { valeur: 24 } } ] } ] },
    { type: 'liste_puces', content: [
        { type: 'element_liste', content: [
            { type: 'paragraphe', content: [ { type: 'text', text: 'Un', marks: [ { type: 'lien', attrs: { href: 'https://exemple.fr' } } ] } ] },
            { type: 'liste_numerotee', content: [
                { type: 'element_liste', content: [ { type: 'paragraphe', content: [ { type: 'text', text: 'Un point un' } ] } ] } ] } ] },
        { type: 'element_liste', content: [ { type: 'paragraphe', content: [ { type: 'text', text: 'Deux', marks: [ { type: 'gras' } ] } ] } ] } ] }
] } ] } }

test('listes imbriquées et marques à valeur : aller-retour', () =>
{
    const doc = new Y.Doc()
    trame_listes.from_json(doc, DOC_LISTES)
    assert.deepEqual(trame_listes.to_json(doc), DOC_LISTES)
})

test('une liste lue par un titre donne ses paragraphes, réunis', () =>
{
    const titre = create_trame(Y, { nodes: { root: { children: [ 'texte' ] }, texte: { properties: { contenu: { type: 'rich_text', blocks: [ 'paragraphe' ], max_blocks: 1 } } } } })
    const doc = new Y.Doc()
    trame_listes.from_json(doc, DOC_LISTES)
    assert.deepEqual(titre.to_json(doc).root.children[0].contenu, [ { type: 'paragraphe', content: [ { type: 'text', text: 'Avant grand Un Un point un Deux' } ] } ])
})

test('un bloc inconnu dans un élément de liste devient un paragraphe', () =>
{
    const doc = new Y.Doc()
    trame_listes.from_json(doc, DOC_LISTES)
    const liste   = doc.getMap('nodes').get('T').get('contenu').get(1)
    const element = liste.get(0)
    const inconnu = new Y.XmlElement('titre')
    element.push([ inconnu ])
    inconnu.push([ new Y.XmlText('Ajout') ])
    const lu = trame_listes.to_json(doc).root.children[0].contenu[1].content[0].content
    assert.deepEqual(lu.at(-1), { type: 'paragraphe', content: [ { type: 'text', text: 'Ajout' } ] })
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { c: { type: 'rich_text', blocks: [ 'l' ], containers: { l: [ 'l' ] } } } } } }), /atteignable/)
})
