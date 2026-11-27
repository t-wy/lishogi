package shogi.variant

import org.specs2.mutable._

import shogi.Board
import shogi.Gote
import shogi.Position
import shogi.Sente
import shogi.Square._
import shogi.format.forsyth.Sfen

final class Dobutsu4x4Test extends Specification {

  "Dobutsu4x4" in {
    "has the requested initial position" in {
      Dobutsu4x4.initialSfen must_== Sfen("prkb/4/4/BKRP b - 1")
    }

    "uses a 4x4 board" in {
      Dobutsu4x4.numberOfFiles must_== 4
      Dobutsu4x4.numberOfRanks must_== 4
      Dobutsu4x4.allSquares.size must_== 16
    }

    "places the pieces from the initial SFEN" in {
      Dobutsu4x4.pieces must_== Map(
        SQ4A -> Gote.pawn,
        SQ3A -> Gote.rook,
        SQ2A -> Gote.king,
        SQ1A -> Gote.bishop,
        SQ4D -> Sente.bishop,
        SQ3D -> Sente.king,
        SQ2D -> Sente.rook,
        SQ1D -> Sente.pawn,
      )
    }

    "serializes the default position to the requested SFEN" in {
      Sfen(Position(Dobutsu4x4)) must_== Dobutsu4x4.initialSfen
    }

    "parses the initial SFEN to the default board" in {
      Dobutsu4x4.initialSfen.toPosition(Dobutsu4x4).get.board.pieces must_== Board(Dobutsu4x4).pieces
    }
  }
}
