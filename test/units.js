'use strict';

var test = require( 'node:test' );
var assert = require( 'node:assert/strict' );
var childProcess = require( 'node:child_process' );
var fs = require( 'node:fs' );
var os = require( 'node:os' );
var path = require( 'node:path' );
var peliasLogger = require( '..' );

var repoRoot = path.resolve( __dirname, '..' );

var LOG_LINES = [
  'var logger = require( process.argv[1] ).get( \'test-label\' );',
  'logger.debug( \'debug message\' );',
  'logger.info( \'info message\' );',
  'logger.warn( \'warn message\' );',
  'logger.error( \'error message\' );',
  'logger.info( \'with meta\', { foo: \'bar\' } );'
].join( '\n' );

/**
 * Run a small logger client in a fresh process so pelias-config picks up
 * the supplied config file at require time.
 */
function runLogger( config, script ){
  var tmpDir = fs.mkdtempSync( path.join( os.tmpdir(), 'pelias-logger-test-' ) );
  var configPath = path.join( tmpDir, 'pelias.json' );
  var env = Object.assign( {}, process.env, { PELIAS_CONFIG: configPath } );

  fs.writeFileSync( configPath, JSON.stringify( config ) );

  try {
    return childProcess.spawnSync( process.execPath, [ '-e', script || LOG_LINES, repoRoot ], {
      encoding: 'utf8',
      env: env
    });
  }
  finally {
    fs.rmSync( tmpDir, { recursive: true, force: true } );
  }
}

function lines( output ){
  var trimmed = output.trim();
  return trimmed.length === 0 ? [] : trimmed.split( /\r?\n/ );
}

test( 'default logger writes timestamped, colorized, labelled logs', function(){
  var result = runLogger( {} );
  var stdout = lines( result.stdout );
  var stderr = lines( result.stderr );

  assert.equal( result.status, 0, result.stderr );
  assert.equal( stdout.length, 4 );
  assert.equal( stderr.length, 1 );

  assert.match( stdout[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z - / );
  assert.match( stdout[0], /\u001b\[34mdebug\u001b\[39m: \[test-label\] debug message$/ );
  assert.match( stdout[1], /\u001b\[32minfo\u001b\[39m: \[test-label\] info message$/ );
  assert.match( stdout[2], /\u001b\[33mwarn\u001b\[39m: \[test-label\] warn message$/ );
  assert.match( stdout[3], /\u001b\[32minfo\u001b\[39m: \[test-label\] with meta foo=bar$/ );
  assert.match( stderr[0], /\u001b\[31merror\u001b\[39m: \[test-label\] error message$/ );
});

test( 'json logger emits one parseable object per line without ANSI colors', function(){
  var result = runLogger( { logger: { json: true } } );
  var stdout = lines( result.stdout );
  var stderr = lines( result.stderr );

  assert.equal( result.status, 0, result.stderr );
  assert.equal( stdout.length, 4 );
  assert.equal( stderr.length, 1 );
  assert.equal( result.stdout.indexOf( '\u001b' ), -1 );
  assert.equal( result.stderr.indexOf( '\u001b' ), -1 );

  var first = JSON.parse( stdout[0] );
  assert.equal( first.level, 'debug' );
  assert.equal( first.message, 'debug message' );
  assert.equal( first.label, 'test-label' );
  assert.match( first.timestamp, /^\d{4}-\d{2}-\d{2}T/ );

  var meta = JSON.parse( stdout[3] );
  assert.equal( meta.foo, 'bar' );
  assert.equal( meta.message, 'with meta' );

  var error = JSON.parse( stderr[0] );
  assert.equal( error.level, 'error' );
  assert.equal( error.message, 'error message' );
});

test( 'timestamp and colorize can both be disabled', function(){
  var result = runLogger( { logger: { timestamp: false, colorize: false } } );

  assert.equal( result.status, 0, result.stderr );
  assert.deepEqual( lines( result.stdout ), [
    'debug: [test-label] debug message',
    'info: [test-label] info message',
    'warn: [test-label] warn message',
    'info: [test-label] with meta foo=bar'
  ]);
  assert.deepEqual( lines( result.stderr ), [
    'error: [test-label] error message'
  ]);
});

test( 'configured log level filters messages below the threshold', function(){
  var result = runLogger( { logger: { level: 'warn', timestamp: false, colorize: false } } );

  assert.equal( result.status, 0, result.stderr );
  assert.deepEqual( lines( result.stdout ), [
    'warn: [test-label] warn message'
  ]);
  assert.deepEqual( lines( result.stderr ), [
    'error: [test-label] error message'
  ]);
});

test( 'get caches loggers by name and exposes winston v3', function(){
  var first = peliasLogger.get( 'cached-logger', { level: 'silent', transports: [] } );
  var second = peliasLogger.get( 'cached-logger' );

  assert.strictEqual( first, second );
  assert.equal( typeof first.info, 'function' );
  assert.equal( typeof peliasLogger.winston.createLogger, 'function' );
  assert.equal( typeof peliasLogger.winston.format.json, 'function' );
  assert.equal( typeof peliasLogger.winston.transports.Console, 'function' );
});

test( 'custom loggerOpts are passed through to winston', function(){
  var script = [
    'var peliasLogger = require( process.argv[1] );',
    'var winston = peliasLogger.winston;',
    'var format = winston.format.combine(',
    '  winston.format.label({ label: \'custom\' }),',
    '  winston.format.printf(function( info ) {',
    '    return info.level + \'|\' + info.label + \'|\' + info.message;',
    '  })',
    ');',
    'var logger = peliasLogger.get( \'custom\', {',
    '  level: \'debug\',',
    '  format: format,',
    '  transports: [ new winston.transports.Console({ stderrLevels: [\'error\'] }) ]',
    '});',
    'logger.debug( \'custom debug\' );',
    'logger.error( \'custom error\' );'
  ].join( '\n' );
  var result = runLogger( {}, script );

  assert.equal( result.status, 0, result.stderr );
  assert.deepEqual( lines( result.stdout ), [ 'debug|custom|custom debug' ] );
  assert.deepEqual( lines( result.stderr ), [ 'error|custom|custom error' ] );
});

test( 'non-string, circular, and empty log entries format cleanly', function(){
  var script = [
    'var logger = require( process.argv[1] ).get( \'test-label\' );',
    'var cyclic = { a: 1 }; cyclic.self = cyclic;',
    'logger.info( { onlyMeta: \'ok\' } );',
    'logger.info( { message: cyclic } );',
    'logger.info( \'with cyclic\', { data: cyclic } );',
    'logger.info();'
  ].join( '\n' );
  var result = runLogger( { logger: { timestamp: false, colorize: false } }, script );
  var stdout = lines( result.stdout );

  assert.equal( result.status, 0, result.stderr );
  assert.equal( stdout.length, 4 );
  assert.equal( stdout[0], 'info: [test-label] { onlyMeta: \'ok\' }' );
  assert.equal( stdout[1].indexOf( '[object Object]' ), -1 );
  assert.match( stdout[1], /Circular/ );
  assert.match( stdout[2], /with cyclic data=.*Circular/ );
  assert.equal( stdout[3], 'info: [test-label]' );
});
