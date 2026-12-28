/**
 * The main module of the logger package.
 */

'use strict';

var winston = require( 'winston' );
var peliasConfig = require( 'pelias-config' );
var util = require( 'util' );

var pkgConfig = peliasConfig.generate().logger;

var baseFields = [ 'level', 'message', 'label', 'timestamp', 'splat' ];

/**
 * Format any metadata passed to a log call the same way winston v2 did
 * for the console transport (for example, `foo=bar`).
 */
function formatMetadata( info ){
  var keys = Object.keys( info ).filter( function( key ){
    return baseFields.indexOf( key ) === -1;
  });

  if( keys.length === 0 ){
    return '';
  }

  return ' ' + keys.map( function( key ){
    var value = info[ key ];
    return key + '=' + ( typeof value === 'string' ? value : util.inspect( value ) );
  }).join( ' ' );
}

/**
 * Build the default console format using winston v3's format API.
 */
function consoleFormat( name ){
  var formats = [];

  // JSON output is intentionally not colorized.
  if( pkgConfig.colorize && !pkgConfig.json ){
    formats.push( winston.format.colorize() );
  }

  if( pkgConfig.timestamp ){
    formats.push( winston.format.timestamp() );
  }

  formats.push( winston.format.label({ label: name }) );

  if( pkgConfig.json ){
    formats.push( winston.format.json() );
  }
  else {
    formats.push( winston.format.printf( function( info ){
      var output = '';

      if( info.timestamp ){
        output += info.timestamp + ' - ';
      }

      var message = '';
      if( info.message !== undefined ){
        message = typeof info.message === 'string' ? info.message : util.inspect( info.message );
      }

      output += info.level + ': [' + info.label + ']' + ( message.length > 0 ? ' ' + message : '' );
      return output + formatMetadata( info );
    }));
  }

  return winston.format.combine.apply( null, formats );
}

function CreateLogger( name, loggerOpts ){
  if( loggerOpts === undefined ){
    loggerOpts = {
      level: pkgConfig.level,
      format: consoleFormat( name ),
      transports: [
        new winston.transports.Console( {
          level: pkgConfig.level,
          stderrLevels: ['emerg', 'alert', 'crit', 'error']
        })
      ]
    };
  }

  return winston.createLogger( loggerOpts );
}

var loggers = {};

/**
 * If a logger named `name` exists, return it; otherwise, create a new one.
 */
function getLogger( name, loggerOpts ){
  if( name in loggers ){
    return loggers[ name ];
  }
  else {
    var logger = new CreateLogger( name, loggerOpts );
    loggers[ name ] = logger;
    return logger;
  }
}

module.exports = {
  get: getLogger,
  winston: winston
};
